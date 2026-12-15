// Threads: kendi gönderilerimize gelen yanıtlara (yorumlara) herkese açık kısa yanıt; detay/sipariş için WhatsApp'a yönlendirir.
// 5 dakikada bir yoklanır. threads_read_replies + threads_manage_replies izni gerekir.
// Riskli yorum (şikâyet/iade) otomatik yanıtlanmaz, insana devredilir. Kapatmak için sunucuda THREADS_AUTO_REPLY=0.
import { q, one, tx } from './db.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';
import { accessToken } from './integrations/external.js';
import { botReply, monthlyBudgetOk, shorten } from './salesbot.js';

const ON = () => process.env.THREADS_AUTO_REPLY !== '0';
const API = () => (process.env.THREADS_API_BASE ?? 'https://graph.threads.net') + '/v1.0';
const WINDOW_DAYS = Number(process.env.THREADS_WINDOW_DAYS ?? 30);
const HOURLY_CAP = 20;
const DAILY_CAP = 100;
const RISKY = /şikayet|şikâyet|iade|bozuk|kırık|kırıl|hasar|yırt|kötü|rezalet|berbat|dolandır|sahtekar|mağdur|parayı|geri öde|avukat|tüketici hakem|gelmedi|geç geldi|yanlış geldi|eksik geldi|memnun değil|cevap vermiyor|ulaşamıyorum|kandır/i;
const BAD_OUT = /iban|kart numara|ön ?ödeme|kapora/i;
const LOW_INTENT = /^[\p{Emoji}\s!.👍👏❤️🔥]*$|^(harika|süper|güzel|çok güzel|mükemmel|bravo|eline sağlık|ellerinize sağlık|helal)[\s!.]*$/iu;

async function th(tok: string, path: string, init: RequestInit = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${API()}${path}${sep}access_token=${encodeURIComponent(tok)}`, init);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e: any = new Error(j.error?.message ?? `Threads ${r.status}`);
    e.status = r.status;
    e.code = j.error?.code;
    throw e;
  }
  return j;
}

async function waLink(ws: string) {
  const w = await one<any>(`SELECT whatsapp FROM chat_widgets WHERE workspace_id=$1`, [ws]);
  return w?.whatsapp ? `https://wa.me/${String(w.whatsapp).replace(/\D/g, '')}` : null;
}

async function upsertThread(conn: any, threadId: string, name: string, text: string, ref: string, meta: any) {
  return tx(async (c) => {
    let conv = (await c.query(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='threads_comment' AND external_thread_id=$2`, [conn.workspace_id, threadId])).rows[0];
    let created = false;
    if (!conv) {
      const contact = (await c.query(`INSERT INTO contacts(workspace_id,name,source,notes) VALUES ($1,$2,'threads',$3) RETURNING id`, [conn.workspace_id, (name ? `@${name}` : 'Threads kullanıcısı').slice(0, 120), name ? `threads:${name}` : null])).rows[0];
      conv = (await c.query(
        `INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id,last_inbound_at,last_message_at,tags) VALUES ($1,$2,'threads_comment',$3,$4,$5,now(),now(),$6) RETURNING id`,
        [conn.workspace_id, conn.id, contact.id, `Threads yorumu · ${text.slice(0, 60)}`, threadId, ['threads-yorum']],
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
registerJob('th_poll', async () => {
  if (!ON()) return;
  const conns = await q<any>(`SELECT * FROM connections WHERE provider='threads' AND status='connected' AND 'threads_manage_replies' = ANY(scopes)`);
  const since = Date.now() - WINDOW_DAYS * 86400 * 1000;
  for (const conn of conns) {
    const me = String(conn.config?.username ?? '').toLowerCase();
    try {
      const tok = await accessToken(conn);
      const posts = await th(tok, `/me/threads?fields=id,timestamp&limit=25`);
      for (const p of posts.data ?? []) {
        if (p.timestamp && new Date(p.timestamp).getTime() < since) break;
        const cv = await th(tok, `/${p.id}/conversation?fields=id,text,username,timestamp,is_reply_owned_by_me,replied_to,hide_status&reverse=false`).catch(() => ({ data: [] }));
        const items: any[] = cv.data ?? [];
        const mine = (x: any) => x.is_reply_owned_by_me === true || (me && String(x.username ?? '').toLowerCase() === me);
        const answered = new Set(items.filter(mine).map((x) => x.replied_to?.id).filter(Boolean));
        for (const r of items) {
          if (mine(r) || answered.has(r.id)) continue;
          if (r.hide_status && r.hide_status !== 'NOT_HUSHED' && r.hide_status !== 'UNHUSHED') continue;
          if (r.timestamp && new Date(r.timestamp).getTime() < since) continue;
          const text = String(r.text ?? '').trim();
          if (!text) continue;
          const t = await upsertThread(conn, `thc:${r.id}`, r.username ?? '', text, `thc:${r.id}`, { reply_id: r.id, post_id: p.id, username: r.username ?? null });
          if (t.msgId && !LOW_INTENT.test(text)) await enqueue('th_auto_reply', { connectionId: conn.id, conversationId: t.convId, messageId: t.msgId, replyId: r.id }, { workspaceId: conn.workspace_id, key: `thauto:${r.id}`, maxAttempts: 3, delaySec: 5 });
        }
      }
      await q(`UPDATE connections SET last_error=NULL WHERE id=$1 AND last_error LIKE 'Yorum%'`, [conn.id]);
    } catch (e: any) {
      if (e?.status === 403 || e?.code === 10) await q(`UPDATE connections SET last_error=$2 WHERE id=$1`, [conn.id, 'Yorum izni yok: Threads bağlantısını "Yeniden bağla" ile onaylayın.']);
      console.error('[threads] yorumlar', e?.message);
    }
  }
});

// ---------------- Otomatik yanıt ----------------
async function hold(ws: string, convId: string, why: string, text: string) {
  await q(`UPDATE conversations SET needs_human=true WHERE id=$1`, [convId]);
  await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'inbox','Threads yorumu size devredildi',$2,$3,$4) ON CONFLICT DO NOTHING`, [
    ws, `${why}: "${text.slice(0, 100)}"`, `/gelen/${convId}`, `thhold:${convId}:${new Date().toISOString().slice(0, 13)}`,
  ]);
}

registerJob('th_auto_reply', async (p: { connectionId: string; conversationId: string; messageId: string; replyId: string }) => {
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
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int h, count(*)::int d FROM messages WHERE workspace_id=$1 AND direction='out' AND meta->>'via'='th_bot' AND created_at > now() - interval '1 day'`,
    [ws],
  );
  if (cnt.h >= HOURLY_CAP || cnt.d >= DAILY_CAP) {
    await enqueue('th_auto_reply', p, { workspaceId: ws, key: `thauto:${p.messageId}:cap:${Math.floor(Date.now() / 1800000)}`, delaySec: 1800 });
    return;
  }
  if (!(await monthlyBudgetOk(ws))) return hold(ws, p.conversationId, 'Aylık yapay zekâ bütçesi doldu', userText);
  const wa = await waLink(ws);
  const widget = { ...((await one<any>(`SELECT * FROM chat_widgets WHERE workspace_id=$1`, [ws])) ?? { bot_name: 'Plisa', pricing_base: null }), workspace_id: ws, whatsapp: null };
  const out = await botReply(widget, { messages: [] }, userText, 'th_comment');
  // Threads yanıtı en fazla 500 karakter; fiyat yok, sonunda WhatsApp sipariş hattı
  let reply = shorten(String(out.reply ?? '').replace(/Dilerseniz iletişim bilgilerinizi bırakın, sizi arayalım\.?/, '').replace(/[^.!?]*\d[\d.,]*\s*(TL|₺)[^.!?]*[.!?]?/gi, '').trim(), 220);
  if (wa && !reply.includes('wa.me')) reply = /whatsapp/i.test(reply) ? (/[?!]\s*$/.test(reply) ? `${reply.trim()} WhatsApp: ${wa}` : `${reply.replace(/[.\s]*$/, '')}: ${wa}`) : `${reply} Sipariş ve ölçü için WhatsApp: ${wa}`.trim();
  if (!reply || BAD_OUT.test(reply)) return hold(ws, p.conversationId, 'Yanıt kurallara uymadı', userText);
  const ins = await one<any>(`INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,idempotency_key,meta) VALUES ($1,$2,'out',$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [
    ws, p.conversationId, reply, `thauto:${p.messageId}`, JSON.stringify({ via: 'th_bot' }),
  ]);
  if (!ins) return;
  try {
    const tok = await accessToken(conn);
    const c = await th(tok, `/me/threads?media_type=TEXT&reply_to_id=${encodeURIComponent(p.replyId)}&text=${encodeURIComponent(reply.slice(0, 500))}`, { method: 'POST' });
    await new Promise((r) => setTimeout(r, 3000));
    const pub = await th(tok, `/me/threads_publish?creation_id=${encodeURIComponent(c.id)}`, { method: 'POST' });
    await q(`UPDATE messages SET delivery_status='sent', provider_message_id=$2 WHERE id=$1`, [ins.id, String(pub?.id ?? '') || null]);
    await q(`UPDATE conversations SET first_response_at=coalesce(first_response_at, now()), last_message_at=now() WHERE id=$1`, [p.conversationId]);
    await audit({ workspaceId: ws, action: 'message.auto_sent', targetId: p.conversationId, meta: { channel: 'threads_comment' } });
  } catch (e: any) {
    await q(`UPDATE messages SET delivery_status='failed', meta = meta || $2::jsonb WHERE id=$1`, [ins.id, JSON.stringify({ error: String(e?.message ?? e).slice(0, 200) })]);
    return hold(ws, p.conversationId, `Gönderilemedi (${String(e?.message ?? e).slice(0, 100)})`, userText);
  }
  if (out.handoff) await hold(ws, p.conversationId, 'Müşteri ustayla görüşmek istiyor', userText);
});
