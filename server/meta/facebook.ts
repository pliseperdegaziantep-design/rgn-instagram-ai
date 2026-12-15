// Facebook Sayfası: yorumlara herkese açık kısa yanıt + Messenger'da satış asistanı yanıtı; ikisi de WhatsApp sipariş hattına yönlendirir.
// Meta uygulaması geliştirme modundayken gerçek kullanıcı webhook'ları gelmediği için 2 dakikada bir yoklanır (Instagram ile aynı yaklaşım).
// Riskli mesaj (şikâyet/iade) otomatik yanıtlanmaz, insana devredilir. Bağlantı izni yoksa sessizce atlanır.
import { q, one, tx } from '../db.js';
import { decrypt } from '../http.js';
import { audit } from '../settings.js';
import { enqueue, registerJob } from '../jobs.js';
import { metaConfig } from './graph.js';
import { activeAdObjects } from './adposts.js';
import { botReply, monthlyBudgetOk, shorten } from '../salesbot.js';

const ON = () => process.env.FB_AUTO_REPLY !== '0';
const WINDOW_DAYS = 7;
const HOURLY_CAP = 40;
const RISKY = /şikayet|şikâyet|iade|bozuk|kırık|kırıl|hasar|yırt|kötü|rezalet|berbat|dolandır|sahtekar|mağdur|parayı|geri öde|avukat|tüketici hakem|gelmedi|geç geldi|yanlış geldi|eksik geldi|memnun değil|cevap vermiyor|ulaşamıyorum|kandır/i;
const BAD_OUT = /iban|kart numara|ön ?ödeme|kapora/i;
const COMMENT_NOTE = /senin gönderine yorum yaptı|gönderinize yorum yaptı|commented on your (post|photo|video|reel)/i;
/** Eski düzenden kalan yorum bildirimi görüşmelerini kapatır (silmez): gerçek mesaj değil, yanıtsız sayılmasınlar. */
registerJob('fb_note_cleanup', async () => {
  const r = await q<any>(
    `UPDATE conversations c SET status='closed', is_unread=false, tags = CASE WHEN 'yorum-bildirimi' = ANY(c.tags) THEN c.tags ELSE array_append(c.tags, 'yorum-bildirimi') END
      WHERE c.channel='messenger' AND c.status<>'closed' AND c.first_response_at IS NULL
        AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.direction='in' AND m.body ~* 'senin gönderine yorum yaptı|gönderinize yorum yaptı|commented on your')
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.direction='out' AND m.delivery_status IN ('sent','manual_sent','delivered','read'))
      RETURNING c.id`,
  );
  if (r.length) console.log('[facebook] yorum bildirimi görüşmesi kapatıldı:', r.length);
});


async function gget(path: string, token: string) {
  const u = `${metaConfig.graphBase}/${metaConfig.version}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`;
  const r = await fetch(u);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message ?? `Graph ${r.status}`);
  return j;
}
async function gpost(path: string, token: string, body: any) {
  const r = await fetch(`${metaConfig.graphBase}/${metaConfig.version}${path}?access_token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message ?? `Graph ${r.status}`);
  return j;
}

async function waLink(ws: string) {
  const w = await one<any>(`SELECT whatsapp FROM chat_widgets WHERE workspace_id=$1`, [ws]);
  return w?.whatsapp ? `https://wa.me/${String(w.whatsapp).replace(/\D/g, '')}` : null;
}

async function upsertThread(a: any, channel: 'facebook_comment' | 'messenger', threadId: string, name: string, text: string, ref: string, meta: any) {
  return tx(async (c) => {
    let conv = (await c.query(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel=$2 AND external_thread_id=$3`, [a.workspace_id, channel, threadId])).rows[0];
    let created = false;
    if (!conv) {
      const contact = (await c.query(`INSERT INTO contacts(workspace_id,name,source,notes) VALUES ($1,$2,'facebook',$3) RETURNING id`, [a.workspace_id, (name || 'Facebook kullanıcısı').slice(0, 120), meta.psid ? `fbid:${meta.psid}` : null])).rows[0];
      conv = (await c.query(
        `INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id,last_inbound_at,last_message_at,tags) VALUES ($1,$2,$3,$4,$5,$6,now(),now(),$7) RETURNING id`,
        [a.workspace_id, a.connection_id, channel, contact.id, `${channel === 'messenger' ? 'Messenger' : 'Facebook yorumu'} · ${text.slice(0, 60)}`, threadId, [channel === 'messenger' ? 'messenger' : 'fb-yorum']],
      )).rows[0];
      created = true;
    }
    const ins = (await c.query(`INSERT INTO messages(workspace_id,conversation_id,direction,body,provider_message_id,external_ref,meta) VALUES ($1,$2,'in',$3,$4,$4,$5) ON CONFLICT DO NOTHING RETURNING id`, [
      a.workspace_id, conv.id, text.slice(0, 5000), ref, JSON.stringify(meta),
    ])).rows[0];
    if (ins && !created) await c.query(`UPDATE conversations SET last_inbound_at=now(), last_message_at=now(), is_unread=true, status=CASE WHEN status='closed' THEN 'open' ELSE status END WHERE id=$1`, [conv.id]);
    return { convId: conv.id as string, msgId: ins?.id as string | undefined, created };
  });
}

// ---------------- Yoklama ----------------
registerJob('fb_poll', async () => {
  if (!ON()) return;
  const accs = await q<any>(`SELECT a.* FROM ig_accounts a JOIN connections c ON c.id=a.connection_id WHERE c.status='connected' AND ('pages_messaging' = ANY(c.scopes) OR 'pages_read_user_content' = ANY(c.scopes))`);
  const since = Math.floor(Date.now() / 1000) - WINDOW_DAYS * 86400;
  for (const a of accs) {
    const token = decrypt(a.page_token_enc);
    const scopes: string[] = (await one<any>(`SELECT scopes FROM connections WHERE id=$1`, [a.connection_id]))?.scopes ?? [];
    // 1) Sayfa gönderilerindeki yorumlar
    if (scopes.includes('pages_read_user_content') && scopes.includes('pages_manage_engagement')) {
      try {
        // Sayfa gönderileri (eski gönderilere gelen yeni yorumlar da dahil) + reklam gönderileri (akışta görünmez)
        const CF = 'comments.order(reverse_chronological).limit(25){id,message,from,created_time,comments.limit(10){from}}';
        const posts = await gget(`/${a.page_id}/posts?fields=id,permalink_url,message,${CF}&limit=25`, token);
        const list: any[] = [...(posts.data ?? [])];
        const seen = new Set(list.map((p) => p.id));
        // Reels ve videolar: Reels görüntüleyicisinde yazılan yorumlar gönderi nesnesine değil video nesnesine bağlanır; /posts bunları eksik döndürür
        for (const edge of ['video_reels', 'videos']) {
          try {
            const vr = await gget(`/${a.page_id}/${edge}?fields=id,permalink_url,${CF}&limit=20`, token);
            for (const v of vr.data ?? []) if (v?.id && !seen.has(v.id)) { list.push(v); seen.add(v.id); }
          } catch (e: any) { console.error(`[facebook] ${edge}`, e?.message); }
        }
        const ads = await activeAdObjects(a.workspace_id);
        for (const sid of ads.fb.filter((x) => !seen.has(x) && x.startsWith(`${a.page_id}_`))) {
          try { list.push(await gget(`/${sid}?fields=id,permalink_url,${CF}`, token)); seen.add(sid); } catch { /* erişilemeyen reklam gönderisi */ }
        }
        for (const p of list) {
          for (const cm of p.comments?.data ?? []) {
            if (!cm?.id || !cm.message || cm.from?.id === a.page_id) continue;
            if (new Date(cm.created_time).getTime() / 1000 < since) continue;
            if ((cm.comments?.data ?? []).some((r: any) => r.from?.id === a.page_id)) continue; // zaten yanıtlanmış
            const t = await upsertThread(a, 'facebook_comment', `fbc:${cm.id}`, cm.from?.name ?? '', cm.message, `fbc:${cm.id}`, { comment_id: cm.id, post_id: p.id, permalink: p.permalink_url ?? null, psid: cm.from?.id ?? null });
            if (t.msgId) await enqueue('fb_auto_reply', { kind: 'comment', igAccountId: a.id, conversationId: t.convId, messageId: t.msgId, commentId: cm.id }, { workspaceId: a.workspace_id, key: `fbauto:${cm.id}`, maxAttempts: 3, delaySec: 5 });
          }
        }
      } catch (e: any) {
        console.error('[facebook] yorumlar', e?.message);
      }
    }
    // 2) Messenger konuşmaları
    if (scopes.includes('pages_messaging')) {
      try {
        const convs = await gget(`/${a.page_id}/conversations?platform=messenger&fields=id,updated_time,participants,messages.limit(5){id,message,from,created_time}&limit=20`, token);
        for (const cv of convs.data ?? []) {
          if (new Date(cv.updated_time).getTime() / 1000 < since) continue;
          const msgs = (cv.messages?.data ?? []).slice().reverse(); // eskiden yeniye
          const last = msgs[msgs.length - 1];
          if (!last || last.from?.id === a.page_id || !last.message) continue; // son söz bizde
          // Messenger kuralı: son müşteri mesajından 24 saat sonra serbest mesaj gönderilemez
          const fresh = Date.now() - new Date(last.created_time).getTime() < 23 * 3600 * 1000;
          const user = (cv.participants?.data ?? []).find((x: any) => x.id !== a.page_id);
          if (!user?.id) continue;
          let lastIn: string | undefined;
          // Facebook, bir gönderiye yorum yapılınca Messenger'da "X senin gönderine yorum yaptı" bildirimi ve yorumun kopyasını
          // gösterir. Bunlar gerçek mesaj değildir (kişiye yazılamaz, Meta #551 döner); yorumun kendisi zaten yorum olarak yanıtlanır.
          const noteTimes = msgs.filter((m: any) => COMMENT_NOTE.test(m.message ?? '')).map((m: any) => new Date(m.created_time).getTime());
          const isEcho = (m: any) => COMMENT_NOTE.test(m.message ?? '') || noteTimes.some((t: number) => Math.abs(new Date(m.created_time).getTime() - t) <= 10000);
          for (const m of msgs) {
            if (m.from?.id === a.page_id || !m.message) continue;
            if (isEcho(m)) continue;
            const t = await upsertThread(a, 'messenger', `msg:${user.id}`, user.name ?? '', m.message, `fbm:${m.id}`, { psid: user.id, fb_conversation: cv.id });
            if (t.msgId) lastIn = t.msgId;
          }
          if (lastIn && fresh) {
            const conv = await one<any>(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='messenger' AND external_thread_id=$2`, [a.workspace_id, `msg:${user.id}`]);
            await enqueue('fb_auto_reply', { kind: 'messenger', igAccountId: a.id, conversationId: conv.id, messageId: lastIn, psid: user.id }, { workspaceId: a.workspace_id, key: `fbauto:m:${lastIn}`, maxAttempts: 3, delaySec: 5 });
          }
        }
      } catch (e: any) {
        console.error('[facebook] messenger', e?.message);
      }
    }
  }
});

// ---------------- Otomatik yanıt ----------------
async function hold(ws: string, convId: string, why: string, text: string) {
  await q(`UPDATE conversations SET needs_human=true WHERE id=$1`, [convId]);
  await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'inbox','Facebook mesajı size devredildi',$2,$3,$4) ON CONFLICT DO NOTHING`, [
    ws, `${why}: "${text.slice(0, 100)}"`, `/gelen/${convId}`, `fbhold:${convId}:${new Date().toISOString().slice(0, 13)}`,
  ]);
}

registerJob('fb_auto_reply', async (p: { kind: 'comment' | 'messenger'; igAccountId: string; conversationId: string; messageId: string; commentId?: string; psid?: string }) => {
  if (!ON()) return;
  const a = await one<any>(`SELECT * FROM ig_accounts WHERE id=$1`, [p.igAccountId]);
  const conv = await one<any>(`SELECT * FROM conversations WHERE id=$1`, [p.conversationId]);
  if (!a || !conv || conv.needs_human) return;
  if (conv.bot_paused_until && new Date(conv.bot_paused_until) > new Date()) return;
  const ws = a.workspace_id;
  const msgs = await q<any>(`SELECT id, direction, body FROM messages WHERE conversation_id=$1 AND direction<>'note' AND coalesce(delivery_status,'')<>'draft' ORDER BY created_at DESC, id DESC LIMIT 20`, [p.conversationId]);
  if (!msgs.length || msgs[0].direction !== 'in' || msgs[0].id !== p.messageId) return;
  const pending: string[] = [];
  let i = 0;
  for (; i < msgs.length && msgs[i].direction === 'in'; i++) pending.unshift(msgs[i].body);
  const userText = pending.slice(-5).join('\n');
  if (RISKY.test(userText)) return hold(ws, p.conversationId, 'Şikâyet/iade olabilir, otomatik yanıt verilmedi', userText);
  const hour = await one<any>(`SELECT count(*)::int n FROM messages WHERE workspace_id=$1 AND direction='out' AND meta->>'via'='fb_bot' AND created_at > now() - interval '1 hour'`, [ws]);
  if (hour.n >= HOURLY_CAP) {
    await enqueue('fb_auto_reply', p, { workspaceId: ws, key: `fbauto:${p.messageId}:cap:${Math.floor(Date.now() / 600000)}`, delaySec: 600 });
    return;
  }
  if (!(await monthlyBudgetOk(ws))) return hold(ws, p.conversationId, 'Aylık yapay zekâ bütçesi doldu', userText);
  const wa = await waLink(ws);
  const widget = { ...((await one<any>(`SELECT * FROM chat_widgets WHERE workspace_id=$1`, [ws])) ?? { bot_name: 'Plisa', pricing_base: null }), workspace_id: ws, whatsapp: null };
  const history = msgs.slice(i, i + 10).reverse().map((m) => ({ role: m.direction === 'in' ? 'user' : 'assistant', text: m.body }));
  const out = await botReply(widget, { messages: history }, userText, p.kind === 'comment' ? 'fb_comment' : 'messenger');
  let reply = String(out.reply ?? '').replace(/Dilerseniz iletişim bilgilerinizi bırakın, sizi arayalım\.?/, '').trim();
  if (p.kind === 'comment') {
    // Herkese açık yorum: fiyat yok, kısa, sonunda WhatsApp sipariş hattı
    reply = shorten(reply.replace(/[^.!?]*\d[\d.,]*\s*(TL|₺)[^.!?]*[.!?]?/gi, '').trim(), 220);
  }
  if (wa && !reply.includes('wa.me')) {
    // Metin zaten WhatsApp'a yönlendiriyorsa yalnız bağlantıyı ekle (aynı çağrıyı iki kez yazma)
    reply = /whatsapp/i.test(reply)
      ? (/[?!]\s*$/.test(reply) ? `${reply.trim()} WhatsApp: ${wa}` : `${reply.replace(/[.\s]*$/, '')}: ${wa}`)
      : `${reply} ${p.kind === 'comment' ? 'Sipariş ve ölçü için WhatsApp:' : 'Siparişi hızlıca tamamlamak için WhatsApp sipariş hattımız:'} ${wa}`.trim();
  }
  if (!reply || BAD_OUT.test(reply)) return hold(ws, p.conversationId, 'Yanıt kurallara uymadı', userText);
  const ins = await one<any>(`INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,idempotency_key,meta) VALUES ($1,$2,'out',$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [
    ws, p.conversationId, reply, `fbauto:${p.messageId}`, JSON.stringify({ via: 'fb_bot' }),
  ]);
  if (!ins) return;
  try {
    const token = decrypt(a.page_token_enc);
    const r = p.kind === 'comment'
      ? await gpost(`/${p.commentId}/comments`, token, { message: reply })
      : await gpost(`/${a.page_id}/messages`, token, { recipient: { id: p.psid }, messaging_type: 'RESPONSE', message: { text: reply.slice(0, 1900) } });
    await q(`UPDATE messages SET delivery_status='sent', provider_message_id=$2 WHERE id=$1`, [ins.id, String(r?.id ?? r?.message_id ?? '') || null]);
    await q(`UPDATE conversations SET first_response_at=coalesce(first_response_at, now()), last_message_at=now() WHERE id=$1`, [p.conversationId]);
    await audit({ workspaceId: ws, action: 'message.auto_sent', targetId: p.conversationId, meta: { channel: p.kind === 'comment' ? 'facebook_comment' : 'messenger' } });
  } catch (e: any) {
    await q(`UPDATE messages SET delivery_status='failed', meta = meta || $2::jsonb WHERE id=$1`, [ins.id, JSON.stringify({ error: String(e?.message ?? e).slice(0, 200) })]);
    return hold(ws, p.conversationId, `Gönderilemedi (${String(e?.message ?? e).slice(0, 100)})`, userText);
  }
  if (out.handoff) await hold(ws, p.conversationId, 'Müşteri ustayla görüşmek istiyor', userText);
});

/** Gelen kutusundan elle gönderim: Facebook yorum yanıtı veya Messenger mesajı (kullanıcının açık eylemiyle). */
export async function sendFacebookReply(conversationId: string, ws: string, text: string) {
  const conv = await one<any>(`SELECT * FROM conversations WHERE id=$1 AND workspace_id=$2`, [conversationId, ws]);
  if (!conv || !['messenger', 'facebook_comment'].includes(conv.channel)) throw new Error('Bu görüşme Facebook üzerinden yanıtlanamaz.');
  // Aynı bağlantıda birden çok Sayfa olabilir: bu çalışma alanının Sayfaları sırayla denenir (yanlış Sayfada Meta "#100" döner)
  const accounts = await q<any>(`SELECT * FROM ig_accounts WHERE connection_id=$1 AND workspace_id=$2 ORDER BY last_synced_at DESC NULLS LAST`, [conv.connection_id, ws]);
  if (!accounts.length) throw new Error('Facebook Sayfası bağlantısı bulunamadı.');
  const lastIn = await one<any>(`SELECT meta, created_at FROM messages WHERE conversation_id=$1 AND direction='in' ORDER BY created_at DESC LIMIT 1`, [conv.id]);
  const meta = lastIn?.meta ?? {};
  if (conv.channel === 'facebook_comment' && !meta.comment_id) throw new Error('Yanıtlanacak yorum bulunamadı.');
  if (conv.channel === 'messenger') {
    if (!meta.psid) throw new Error('Müşterinin Messenger kimliği bulunamadı.');
    if (lastIn && Date.now() - new Date(lastIn.created_at).getTime() > 24 * 3600 * 1000) throw new Error('Müşterinin son mesajının üzerinden 24 saat geçti; Messenger kuralları gereği yanıt gönderilemez.');
  }
  let lastErr: any = null;
  for (const a of accounts) {
    try {
      const token = decrypt(a.page_token_enc);
      const r = conv.channel === 'facebook_comment'
        ? await gpost(`/${meta.comment_id}/comments`, token, { message: text.slice(0, 1900) })
        : await gpost(`/${a.page_id}/messages`, token, { recipient: { id: meta.psid }, messaging_type: 'RESPONSE', message: { text: text.slice(0, 1900) } });
      return { id: String(r?.message_id ?? r?.id ?? '') || null };
    } catch (e: any) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error('Gönderilemedi.');
}
