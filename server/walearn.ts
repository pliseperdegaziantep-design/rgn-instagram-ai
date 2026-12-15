// WhatsApp'tan öğrenme (yalnız oku hattı, Ferhat'ın kararı 15.12.2026).
// Müşterinin sorusu → işletmenin telefondan verdiği GERÇEK cevap (smb_message_echoes / history) çiftleri çıkarılır.
//  - Fiyat geçen soru/cevap ALINMAZ (fiyat her zaman güncel fiyat listesinden verilir).
//  - Ön ödeme / kapora / IBAN / havale geçen çift alınmaz.
//  - Metin yeniden KVKK ayıklayıcısından geçer (çift savunma).
//  - Kritik olmayan çift kendiliğinden öğrenilir ve marka hafızasına ("WhatsApp soru-cevap hafızası") yazılır;
//    Plisa (site satış asistanı, salesbot.ts) bu hafızayı searchKnowledge ile kullanır.
//  - Kritik konu (learning.ts isCritical: garanti, iade, teslim, ödeme, bölge…) hafızaya kendiliğinden YAZILMAZ;
//    Ferhat'a bir kez soru olarak gider (aynı konu tekrar sorulmaz, günde en çok WA_DAILY_ASK yeni soru).
//  - 12 ay saklama: daha eski WhatsApp mesajları, öğrenilen çiftler ve boş kalan takma adlı kişiler silinir.
import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one, pool } from './db.js';
import { enqueue, registerJob } from './jobs.js';
import { wsAuth, idParam, notFound } from './http.js';
import { audit } from './settings.js';
import { isCritical, recordSuggestion } from './learning.js';
import { PRICE } from './qamemory.js';
import { redactWaText, waHash } from './waprivacy.js';

export const WA_MEMORY_TITLE = 'WhatsApp soru-cevap hafızası (otomatik)';
const WA_DAILY_ASK = 5;
const PREPAY = /kapora|kaparo|ön ?ödeme|on ?odeme|peşin ödeme|pesin odeme|\biban\b|\[iban\]|hesap numara|havale|\beft\b|\[kart\]|kart numara/i;
const MEDIA = /\[(?:Fotoğraf|Video|Sesli mesaj|Belge|Çıkartma|Konum|Kişi kartı|Medya|Mesaj|Desteklenmeyen)[^\]]*\]/gi;
const SMALL_TALK = /^(merhaba|merhabalar|selam|selamlar|iyi günler|iyi akşamlar|günaydın|tamam|tamamdır|ok|olur|peki|teşekkür\w*|tesekkur\w*|sağ ?ol\w*|eyvallah|rica ederim|👍|🙏)[\s.!,]*$/i;
const fold = (t: string) => t.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const clean = (t: string) => redactWaText(String(t ?? '').replace(MEDIA, ' ')).text.replace(/\s+/g, ' ').trim();

export type Msg = { id: string; direction: 'in' | 'out'; body: string; created_at: string | Date; via?: string | null };
export type Pair = { qMsgId: string; question: string; answer: string; at: Date; upto: Date };

/** Sohbetten soru → cevap çiftleri: art arda müşteri mesajları = soru, ardından 24 saat içinde gelen art arda işletme mesajları = cevap. */
export function extractPairs(msgs: Msg[]): Pair[] {
  const out: Pair[] = [];
  let i = 0;
  while (i < msgs.length) {
    if (msgs[i].direction !== 'in') { i++; continue; }
    const qs: Msg[] = [];
    while (i < msgs.length && msgs[i].direction === 'in') qs.push(msgs[i++]);
    const as: Msg[] = [];
    const lastQ = new Date(qs[qs.length - 1].created_at).getTime();
    while (i < msgs.length && msgs[i].direction === 'out') {
      // Bot cevabı öğrenilmez; yalnız işletmenin kendi cevabı
      if (msgs[i].via !== 'bot' && new Date(msgs[i].created_at).getTime() - lastQ <= 24 * 3600e3) as.push(msgs[i]);
      i++;
    }
    if (!as.length) continue;
    const question = clean(qs.map((m) => m.body).join(' ')).slice(0, 300);
    const answer = clean(as.map((m) => m.body).join(' ')).slice(0, 400);
    out.push({ qMsgId: qs[0].id, question, answer, at: new Date(qs[0].created_at), upto: new Date(as[as.length - 1].created_at) });
  }
  return out;
}

export type Verdict = 'ok' | 'price' | 'prepay' | 'trivial';
/** Çift hafızaya alınabilir mi? */
export function judgePair(p: { question: string; answer: string }): Verdict {
  const qu = p.question, an = p.answer;
  if (!qu || !an || !/[\p{L}]{3,}/u.test(qu) || !/[\p{L}]{3,}/u.test(an)) return 'trivial';
  if (SMALL_TALK.test(qu) || SMALL_TALK.test(an) || qu.length < 10 || an.length < 8) return 'trivial';
  if (PRICE.test(qu) || PRICE.test(an)) return 'price';
  if (PREPAY.test(qu) || PREPAY.test(an)) return 'prepay';
  return 'ok';
}

/** Yeni çiftleri işler: kritik olmayan → öğrenildi; kritik → Ferhat'a tek soru. Ardından hafıza belgesini yeniler. */
export async function learnFromWhatsApp(ws: string) {
  const convs = await q<any>(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='whatsapp' ORDER BY last_message_at DESC LIMIT 3000`, [ws]);
  const stats = { pairs: 0, learned: 0, asked: 0, known: 0, skipped_price: 0, skipped_prepay: 0, skipped_trivial: 0, deferred: 0 };
  const askedToday = await one<any>(`SELECT count(*)::int n FROM wa_learned WHERE workspace_id=$1 AND status='asked' AND created_at > now() - interval '1 day'`, [ws]);
  let askBudget = Math.max(0, WA_DAILY_ASK - (askedToday?.n ?? 0));
  for (const c of convs) {
    const msgs = await q<Msg>(
      `SELECT m.id, m.direction, m.body, m.created_at, m.meta->>'via' via FROM messages m
        WHERE m.conversation_id=$1 AND m.direction IN ('in','out') AND coalesce(m.delivery_status,'') NOT IN ('draft','queued','failed')
          AND m.created_at > coalesce((SELECT max(l.upto) FROM wa_learned l WHERE l.conversation_id=$1), '-infinity')
        ORDER BY m.created_at, m.id`,
      [c.id],
    );
    // Yalnız son işlenen cevaptan sonraki mesajlar okunur (her sohbette su seviyesi: wa_learned.upto)
    if (!msgs.some((m) => m.direction === 'in')) continue;
    for (const p of extractPairs(msgs)) {
      stats.pairs++;
      const v = judgePair(p);
      if (v !== 'ok') {
        stats[`skipped_${v}` as 'skipped_price']++;
        await q(`INSERT INTO wa_learned(workspace_id,conversation_id,question_msg_id,qkey,question,answer,status,msg_at,upto) VALUES ($1,$2,$3,$4,'','','skipped',$5,$6) ON CONFLICT DO NOTHING`, [ws, c.id, p.qMsgId, `skip:${p.qMsgId}`, p.at, p.upto]);
        continue;
      }
      const qkey = fold(p.question).slice(0, 80);
      const dup = await one<any>(`SELECT id FROM wa_learned WHERE workspace_id=$1 AND qkey=$2`, [ws, qkey]);
      if (dup) {
        await q(`INSERT INTO wa_learned(workspace_id,conversation_id,question_msg_id,qkey,question,answer,status,msg_at,upto) VALUES ($1,$2,$3,$4,'','','skipped',$5,$6) ON CONFLICT DO NOTHING`, [ws, c.id, p.qMsgId, `dup:${p.qMsgId}`, p.at, p.upto]);
        continue;
      }
      let status: 'learned' | 'asked' | 'known' = 'learned';
      if (isCritical(`${p.question} ${p.answer}`)) {
        if (askBudget <= 0) { stats.deferred++; break; } // yarın sorulur; bu sohbette su seviyesi ilerlemez, kuyruk dolmaz
        const text = `WhatsApp'ta müşteri sordu: "${p.question}" — Telefondan verilen cevap: "${p.answer}". Plisa bu konuda böyle cevap versin mi?`;
        const r = await recordSuggestion(pool, ws, null, text, null, null);
        status = r === 'known' ? 'known' : 'asked';
        if (r === 'asked') askBudget--;
      }
      const ins = await one<any>(
        `INSERT INTO wa_learned(workspace_id,conversation_id,question_msg_id,qkey,question,answer,status,msg_at,upto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
        [ws, c.id, p.qMsgId, qkey, p.question, p.answer, status, p.at, p.upto],
      );
      if (ins) stats[status]++;
    }
  }
  const mem = await rebuildWaMemory(ws);
  await q(`UPDATE connections SET config = config || $2::jsonb WHERE workspace_id=$1 AND provider='whatsapp'`, [ws, JSON.stringify({ learn_stats: { ...stats, at: new Date().toISOString() } })]);
  return { ...stats, memory_items: mem.items };
}

/** "WhatsApp soru-cevap hafızası" belgesini öğrenilmiş (kaldırılmamış) çiftlerden yeniden yazar. */
export async function rebuildWaMemory(ws: string) {
  const rows = await q<any>(`SELECT question, answer FROM wa_learned WHERE workspace_id=$1 AND status='learned' ORDER BY msg_at DESC LIMIT 400`, [ws]);
  const ex = await one<any>(`SELECT id, raw_text FROM knowledge_sources WHERE workspace_id=$1 AND title=$2 LIMIT 1`, [ws, WA_MEMORY_TITLE]);
  if (!rows.length) {
    if (ex) await q(`DELETE FROM knowledge_sources WHERE id=$1`, [ex.id]);
    return { items: 0 };
  }
  const text = [
    'Bu belge, WhatsApp hattında müşterilerin sorduğu sorular ve işletmenin telefondan verdiği gerçek cevaplardan otomatik derlenir.',
    'KURAL: Fiyat bilgisi bu belgede YOKTUR ve buradan fiyat verilmez; fiyat her zaman güncel fiyat listesinden verilir. Ön ödeme/kapora istenmez.',
    'Kişisel veri (ad, numara, adres) ayıklanmıştır.',
    '',
    ...rows.map((r) => `SORU (WhatsApp): ${r.question}\nCEVAP: ${r.answer}\n`),
  ].join('\n');
  if (ex && ex.raw_text === text) return { items: rows.length, unchanged: true };
  let id: string, version: number;
  if (ex) {
    const u = await one<any>(`UPDATE knowledge_sources SET raw_text=$2, version=version+1, status='queued', updated_at=now() WHERE id=$1 RETURNING id, version`, [ex.id, text]);
    id = u.id; version = u.version;
  } else {
    const n = await one<any>(`INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,mime_type) VALUES ($1,$2,'faq',$3,'text/plain') RETURNING id, version`, [ws, WA_MEMORY_TITLE, text]);
    id = n.id; version = n.version;
  }
  await enqueue('index_source', { sourceId: id }, { workspaceId: ws, key: `index:${id}:${version}` });
  return { items: rows.length };
}

/** 12 ay saklama + eski (ham numaralı) WhatsApp kayıtlarını takma ada çevirme. */
export async function waRetention() {
  // Eski düzenden kalan ham numaralı sohbetler (wa:<numara>) → takma ad, ad/numara silinir, metin ayıklanır
  const legacy = process.env.WA_ALLOW_SEND === '1' ? [] : await q<any>(`SELECT id, workspace_id, contact_id, external_thread_id FROM conversations WHERE channel='whatsapp' AND external_thread_id LIKE 'wa:%'`);
  for (const v of legacy) {
    const h = waHash(String(v.external_thread_id).slice(3));
    const ext = `wah:${h}`;
    const target = await one<any>(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='whatsapp' AND external_thread_id=$2`, [v.workspace_id, ext]);
    for (const m of await q<any>(`SELECT id, body FROM messages WHERE conversation_id=$1`, [v.id]))
      await q(`UPDATE messages SET body=$2, meta = meta - 'wa_id' - 'media_id' WHERE id=$1`, [m.id, redactWaText(m.body).text || '[Mesaj]']);
    if (target) {
      await q(`UPDATE messages m SET conversation_id=$2 WHERE m.conversation_id=$1 AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.conversation_id=$2 AND x.external_ref=m.external_ref)`, [v.id, target.id]);
      await q(`DELETE FROM conversations WHERE id=$1`, [v.id]);
    } else {
      await q(`UPDATE conversations SET external_thread_id=$2, subject=$3, status='closed', is_unread=false, tags = array(SELECT DISTINCT unnest(tags || ARRAY['wa_okuma'])) WHERE id=$1`, [v.id, ext, `WhatsApp · kişi ${h.slice(0, 6)}`]);
    }
    if (v.contact_id) await q(`UPDATE contacts SET name=$2, phone=NULL, email=NULL, tags = array(SELECT DISTINCT unnest(tags || ARRAY['wa_okuma'])) WHERE id=$1 AND source='whatsapp'`, [v.contact_id, `WhatsApp kişi ${h.slice(0, 6)}`]);
  }
  const del = await q<any>(
    `DELETE FROM messages m USING conversations v WHERE v.id=m.conversation_id AND v.channel='whatsapp' AND m.created_at < now() - interval '12 months' RETURNING m.id`,
  );
  await q(`DELETE FROM wa_learned WHERE msg_at < now() - interval '12 months'`);
  await q(`DELETE FROM conversations v WHERE v.channel='whatsapp' AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=v.id)`);
  await q(`DELETE FROM contacts c WHERE c.source='whatsapp' AND 'wa_okuma' = ANY(c.tags) AND NOT EXISTS (SELECT 1 FROM conversations v WHERE v.contact_id=c.id)`);
  if (del.length) for (const w of await q<any>(`SELECT DISTINCT workspace_id id FROM wa_learned`)) await rebuildWaMemory(w.id);
  return { deleted_messages: del.length };
}

registerJob('wa_learn', async (p: { workspaceId: string }) => {
  const ws = await one<any>(`SELECT ai_paused FROM workspaces WHERE id=$1`, [p.workspaceId]);
  if (!ws || ws.ai_paused) return;
  await learnFromWhatsApp(p.workspaceId);
});
registerJob('wa_retention', async () => {
  console.log('[whatsapp] saklama', JSON.stringify(await waRetention()));
});
/** Zamanlayıcıdan: günde bir saklama temizliği, 6 saatte bir öğrenme (webhook kaçırılsa da) */
export async function scheduleWaJobs() {
  const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  await enqueue('wa_retention', {}, { key: `waret:${day}`, maxAttempts: 2 }).catch(() => {});
  const six = Math.floor(Date.now() / (6 * 3600e3));
  for (const w of await q<any>(`SELECT DISTINCT workspace_id id FROM connections WHERE provider='whatsapp'`))
    await enqueue('wa_learn', { workspaceId: w.id }, { workspaceId: w.id, key: `walearn6:${w.id}:${six}`, maxAttempts: 1 }).catch(() => {});
}

export async function registerWaLearn(app: FastifyInstance) {
  app.get('/api/ws/whatsapp/learned', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.read');
    const counts = await one<any>(
      `SELECT count(*) FILTER (WHERE status='learned')::int learned, count(*) FILTER (WHERE status='asked')::int asked,
              count(*) FILTER (WHERE status='known')::int known, count(*) FILTER (WHERE status='removed')::int removed
         FROM wa_learned WHERE workspace_id=$1`,
      [ctx.workspaceId],
    );
    const msgs = await one<any>(
      `SELECT count(*) FILTER (WHERE m.direction='in')::int incoming, count(*) FILTER (WHERE m.direction='out')::int replies,
              count(*) FILTER (WHERE m.meta->>'source'='history')::int history, count(DISTINCT m.conversation_id)::int threads
         FROM messages m JOIN conversations v ON v.id=m.conversation_id WHERE v.workspace_id=$1 AND v.channel='whatsapp'`,
      [ctx.workspaceId],
    );
    const conn = await one<any>(`SELECT config FROM connections WHERE workspace_id=$1 AND provider='whatsapp' ORDER BY updated_at DESC LIMIT 1`, [ctx.workspaceId]);
    const items = await q<any>(`SELECT id, question, answer, status, msg_at FROM wa_learned WHERE workspace_id=$1 AND status IN ('learned','asked','known') ORDER BY msg_at DESC LIMIT 200`, [ctx.workspaceId]);
    return {
      learn_only: true,
      counts: { ...counts, ...msgs },
      history: { status: conn?.config?.history_status ?? null, progress: conn?.config?.history_progress ?? null },
      last_run: conn?.config?.learn_stats ?? null,
      items,
    };
  });
  app.delete('/api/ws/whatsapp/learned/:id', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const id = idParam(req);
    const r = await one<any>(`UPDATE wa_learned SET status='removed', question='', answer='' WHERE id=$1 AND workspace_id=$2 AND status IN ('learned','asked','known') RETURNING id`, [id, ctx.workspaceId]);
    if (!r) throw notFound();
    await rebuildWaMemory(ctx.workspaceId);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'whatsapp.learned_remove', targetId: id });
    return { ok: true };
  });
  app.post('/api/ws/whatsapp/learned/run', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    return learnFromWhatsApp(ctx.workspaceId);
  });

  // Plisa V2 (sitenin kendi sohbeti) için sunucudan sunucuya okuma: yalnız öğrenilmiş, ayıklanmış, fiyatsız çiftler.
  // Kapalıdır; PLISA_MEMORY_KEY tanımlanınca açılır. Anahtar tarayıcıya konmaz (site sunucusu çağırır).
  app.post('/api/public/plisa/wa-memory', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const secret = process.env.PLISA_MEMORY_KEY ?? '';
    const got = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (secret.length < 24 || got.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return reply.status(401).send({ error: 'yetkisiz' });
    const b = z.object({ widget_key: z.string().min(8).max(100), q: z.string().trim().min(2).max(500), limit: z.number().int().min(1).max(5).default(3) }).parse(req.body);
    const w = await one<any>(`SELECT workspace_id FROM chat_widgets WHERE public_key=$1`, [b.widget_key]);
    if (!w) return reply.status(404).send({ error: 'yok' });
    const query = redactWaText(b.q).text;
    const items = await q<any>(
      `SELECT question, answer FROM wa_learned WHERE workspace_id=$1 AND status='learned' AND (similarity(question, $2) > 0.12 OR question ILIKE '%' || $2 || '%')
        ORDER BY similarity(question, $2) DESC LIMIT $3`,
      [w.workspace_id, query, b.limit],
    );
    return { items, note: 'Fiyat içermez; fiyat her zaman güncel fiyat listesinden verilir.' };
  });
}
