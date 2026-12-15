// YouTube (Shorts dahil): kanal videolarına gelen yorumlara herkese açık kısa yanıt; detay/sipariş için WhatsApp sipariş hattına yönlendirir.
// 5 dakikada bir yoklanır (YouTube yorum webhook'u yok). Kota: commentThreads.list 1 birim, comments.insert 50 birim (günlük 10.000).
// Riskli yorum (şikâyet/iade) otomatik yanıtlanmaz, insana devredilir. youtube.force-ssl izni yoksa sessizce atlanır.
import { q, one, tx } from './db.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';
import { accessToken } from './integrations/external.js';
import { botReply, monthlyBudgetOk, shorten } from './salesbot.js';

const ON = () => process.env.YT_AUTO_REPLY !== '0';
const API = () => process.env.YT_API_BASE ?? 'https://www.googleapis.com/youtube/v3';
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
// YouTube'da yorumlar uzun süre görünür kalır; son 30 günün yanıtsız yorumları da cevaplanır
const WINDOW_DAYS = Number(process.env.YT_WINDOW_DAYS ?? 30);
const HOURLY_CAP = 30;
const DAILY_CAP = 120; // 120 × 50 birim = 6.000 kota; yükleme için pay kalır
const RISKY = /şikayet|şikâyet|iade|bozuk|kırık|kırıl|hasar|yırt|kötü|rezalet|berbat|dolandır|sahtekar|mağdur|parayı|geri öde|avukat|tüketici hakem|gelmedi|geç geldi|yanlış geldi|eksik geldi|memnun değil|cevap vermiyor|ulaşamıyorum|kandır/i;
const BAD_OUT = /iban|kart numara|ön ?ödeme|kapora/i;
// Soru/ilgi içermeyen kısa övgü ("harika 👏") için yanıt üretme; yalnızca beğeni gibi sessiz kal
const LOW_INTENT = /^[\p{Emoji}\s!.👍👏❤️🔥]*$|^(harika|süper|güzel|çok güzel|mükemmel|bravo|eline sağlık|ellerinize sağlık|helal)[\s!.]*$/iu;

async function yt(tok: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${API()}${path}`, { ...init, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e: any = new Error(j.error?.message ?? `YouTube ${r.status}`);
    e.status = r.status;
    e.reason = j.error?.errors?.[0]?.reason;
    throw e;
  }
  return j;
}
const strip = (html: string) => String(html ?? '').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

async function waLink(ws: string) {
  const w = await one<any>(`SELECT whatsapp FROM chat_widgets WHERE workspace_id=$1`, [ws]);
  return w?.whatsapp ? `https://wa.me/${String(w.whatsapp).replace(/\D/g, '')}` : null;
}

async function upsertThread(conn: any, threadId: string, name: string, text: string, ref: string, meta: any) {
  return tx(async (c) => {
    let conv = (await c.query(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='youtube_comment' AND external_thread_id=$2`, [conn.workspace_id, threadId])).rows[0];
    let created = false;
    if (!conv) {
      const contact = (await c.query(`INSERT INTO contacts(workspace_id,name,source,notes) VALUES ($1,$2,'youtube',$3) RETURNING id`, [conn.workspace_id, (name || 'YouTube izleyicisi').slice(0, 120), meta.author_channel ? `ytch:${meta.author_channel}` : null])).rows[0];
      conv = (await c.query(
        `INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id,last_inbound_at,last_message_at,tags) VALUES ($1,$2,'youtube_comment',$3,$4,$5,now(),now(),$6) RETURNING id`,
        [conn.workspace_id, conn.id, contact.id, `YouTube yorumu · ${text.slice(0, 60)}`, threadId, ['yt-yorum']],
      )).rows[0];
      created = true;
    }
    const ins = (await c.query(`INSERT INTO messages(workspace_id,conversation_id,direction,body,provider_message_id,external_ref,meta) VALUES ($1,$2,'in',$3,$4,$4,$5) ON CONFLICT DO NOTHING RETURNING id`, [
      conn.workspace_id, conv.id, text.slice(0, 5000), ref, JSON.stringify(meta),
    ])).rows[0];
    if (ins && !created) await c.query(`UPDATE conversations SET last_inbound_at=now(), last_message_at=now(), is_unread=true, status=CASE WHEN status='closed' THEN 'open' ELSE status END WHERE id=$1`, [conv.id]);
    return { convId: conv.id as string, msgId: ins?.id as string | undefined };
  });
}

// ---------------- Yoklama ----------------
registerJob('yt_poll', async () => {
  if (!ON()) return;
  const conns = await q<any>(`SELECT * FROM connections WHERE provider='youtube' AND status='connected' AND $1 = ANY(scopes)`, [SCOPE]);
  const since = Date.now() - WINDOW_DAYS * 86400 * 1000;
  for (const conn of conns) {
    const channelId = conn.config?.channel_id;
    if (!channelId) continue;
    try {
      const tok = await accessToken(conn);
      const r = await yt(tok, `/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&order=time&maxResults=50&textFormat=plainText`);
      for (const th of r.items ?? []) {
        const top = th.snippet?.topLevelComment;
        const s = top?.snippet;
        if (!top?.id || !s) continue;
        if (new Date(s.publishedAt).getTime() < since) break; // sıralı: eskiye geldik
        if (s.authorChannelId?.value === channelId) continue; // kendi yorumumuz
        if ((th.replies?.comments ?? []).some((x: any) => x.snippet?.authorChannelId?.value === channelId)) continue; // zaten yanıtlanmış
        if ((th.snippet?.totalReplyCount ?? 0) > (th.replies?.comments?.length ?? 0)) {
          // Yanıtların hepsi gelmedi; kanal yanıtlamış mı diye tam listeyi kontrol et
          const all = await yt(tok, `/comments?part=snippet&parentId=${top.id}&maxResults=100`).catch(() => ({ items: [] }));
          if ((all.items ?? []).some((x: any) => x.snippet?.authorChannelId?.value === channelId)) continue;
        }
        const text = strip(s.textDisplay ?? s.textOriginal);
        if (!text) continue;
        const t = await upsertThread(conn, `ytc:${top.id}`, s.authorDisplayName ?? '', text, `ytc:${top.id}`, {
          comment_id: top.id, video_id: th.snippet?.videoId ?? s.videoId ?? null, author_channel: s.authorChannelId?.value ?? null,
          permalink: th.snippet?.videoId ? `https://www.youtube.com/watch?v=${th.snippet.videoId}&lc=${top.id}` : null,
        });
        if (t.msgId && !LOW_INTENT.test(text)) await enqueue('yt_auto_reply', { connectionId: conn.id, conversationId: t.convId, messageId: t.msgId, commentId: top.id }, { workspaceId: conn.workspace_id, key: `ytauto:${top.id}`, maxAttempts: 3, delaySec: 5 });
      }
      await q(`UPDATE connections SET last_error=NULL WHERE id=$1 AND last_error LIKE 'Yorum%'`, [conn.id]);
    } catch (e: any) {
      if (e?.reason === 'insufficientPermissions' || e?.status === 403) {
        await q(`UPDATE connections SET last_error=$2 WHERE id=$1`, [conn.id, 'Yorum izni yok: YouTube bağlantısını "Yeniden bağla" ile onaylayın.']);
      }
      console.error('[youtube] yorumlar', e?.message);
    }
  }
});

// ---------------- Otomatik yanıt ----------------
async function hold(ws: string, convId: string, why: string, text: string) {
  await q(`UPDATE conversations SET needs_human=true WHERE id=$1`, [convId]);
  await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'inbox','YouTube yorumu size devredildi',$2,$3,$4) ON CONFLICT DO NOTHING`, [
    ws, `${why}: "${text.slice(0, 100)}"`, `/gelen/${convId}`, `ythold:${convId}:${new Date().toISOString().slice(0, 13)}`,
  ]);
}

registerJob('yt_auto_reply', async (p: { connectionId: string; conversationId: string; messageId: string; commentId: string }) => {
  if (!ON()) return;
  const conn = await one<any>(`SELECT * FROM connections WHERE id=$1 AND status='connected'`, [p.connectionId]);
  const conv = await one<any>(`SELECT * FROM conversations WHERE id=$1`, [p.conversationId]);
  if (!conn || !conv || conv.needs_human) return;
  if (conv.bot_paused_until && new Date(conv.bot_paused_until) > new Date()) return;
  const ws = conn.workspace_id;
  const last = await one<any>(`SELECT id, body FROM messages WHERE conversation_id=$1 AND direction<>'note' ORDER BY created_at DESC, id DESC LIMIT 1`, [p.conversationId]);
  if (!last || last.id !== p.messageId) return;
  const userText = last.body;
  if (RISKY.test(userText)) return hold(ws, p.conversationId, 'Şikâyet/iade olabilir, otomatik yanıt verilmedi', userText);
  const cnt = await one<any>(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int h, count(*)::int d FROM messages WHERE workspace_id=$1 AND direction='out' AND meta->>'via'='yt_bot' AND created_at > now() - interval '1 day'`,
    [ws],
  );
  if (cnt.h >= HOURLY_CAP || cnt.d >= DAILY_CAP) {
    await enqueue('yt_auto_reply', p, { workspaceId: ws, key: `ytauto:${p.messageId}:cap:${Math.floor(Date.now() / 1800000)}`, delaySec: 1800 });
    return;
  }
  if (!(await monthlyBudgetOk(ws))) return hold(ws, p.conversationId, 'Aylık yapay zekâ bütçesi doldu', userText);
  const wa = await waLink(ws);
  const widget = { ...((await one<any>(`SELECT * FROM chat_widgets WHERE workspace_id=$1`, [ws])) ?? { bot_name: 'Plisa', pricing_base: null }), workspace_id: ws, whatsapp: null };
  const out = await botReply(widget, { messages: [] }, userText, 'yt_comment');
  // Herkese açık yorum: fiyat yok, kısa, sonunda WhatsApp sipariş hattı
  let reply = shorten(String(out.reply ?? '').replace(/Dilerseniz iletişim bilgilerinizi bırakın, sizi arayalım\.?/, '').replace(/[^.!?]*\d[\d.,]*\s*(TL|₺)[^.!?]*[.!?]?/gi, '').trim(), 220);
  if (wa && !reply.includes('wa.me')) reply = /whatsapp/i.test(reply) ? (/[?!]\s*$/.test(reply) ? `${reply.trim()} WhatsApp: ${wa}` : `${reply.replace(/[.\s]*$/, '')}: ${wa}`) : `${reply} Sipariş ve ölçü için WhatsApp: ${wa}`.trim();
  if (!reply || BAD_OUT.test(reply)) return hold(ws, p.conversationId, 'Yanıt kurallara uymadı', userText);
  const ins = await one<any>(`INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,idempotency_key,meta) VALUES ($1,$2,'out',$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [
    ws, p.conversationId, reply, `ytauto:${p.messageId}`, JSON.stringify({ via: 'yt_bot' }),
  ]);
  if (!ins) return;
  try {
    const tok = await accessToken(conn);
    const r = await yt(tok, `/comments?part=snippet`, { method: 'POST', body: JSON.stringify({ snippet: { parentId: p.commentId, textOriginal: reply } }) });
    await q(`UPDATE messages SET delivery_status='sent', provider_message_id=$2 WHERE id=$1`, [ins.id, String(r?.id ?? '') || null]);
    await q(`UPDATE conversations SET first_response_at=coalesce(first_response_at, now()), last_message_at=now() WHERE id=$1`, [p.conversationId]);
    await audit({ workspaceId: ws, action: 'message.auto_sent', targetId: p.conversationId, meta: { channel: 'youtube_comment' } });
  } catch (e: any) {
    await q(`UPDATE messages SET delivery_status='failed', meta = meta || $2::jsonb WHERE id=$1`, [ins.id, JSON.stringify({ error: String(e?.message ?? e).slice(0, 200) })]);
    return hold(ws, p.conversationId, `Gönderilemedi (${String(e?.message ?? e).slice(0, 100)})`, userText);
  }
  if (out.handoff) await hold(ws, p.conversationId, 'Müşteri ustayla görüşmek istiyor', userText);
});
