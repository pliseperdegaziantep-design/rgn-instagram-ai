// Yorum soru-cevap hafızası: yorumlarda sorulan sorular ve gerçekten gönderilmiş cevaplar marka hafızasına yazılır.
// Fiyat içeren soru ve cevaplar ALINMAZ (fiyat her zaman güncel fiyat listesinden verilir). Kullanıcı adı saklanmaz.
import { q, one } from './db.js';
import { enqueue, registerJob } from './jobs.js';

const TITLE = 'Yorum soru-cevap hafızası (otomatik)';
export const PRICE = /\d[\d.,]*\s*(tl|₺|lira)\b|fiyat|fıyat|ücret|ucret|kaç para|kac para|ne kadar|kaça|kaca|metrekare(si)?\s*(kaç|ne)|indirim|kampanya/i;
const CHANNELS = ['instagram_comment', 'facebook_comment', 'threads_comment', 'youtube_comment'];
const LABEL: Record<string, string> = { instagram_comment: 'Instagram', facebook_comment: 'Facebook', threads_comment: 'Threads', youtube_comment: 'YouTube' };
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

export async function buildQaMemory(ws: string) {
  const rows = await q<any>(
    `SELECT v.channel,
            (SELECT body FROM messages m WHERE m.conversation_id=v.id AND m.direction='in' ORDER BY m.created_at LIMIT 1) question,
            (SELECT body FROM messages m WHERE m.conversation_id=v.id AND m.direction='out' AND m.delivery_status IN ('sent','manual_sent','delivered','read') ORDER BY m.created_at DESC LIMIT 1) answer,
            v.created_at
       FROM conversations v WHERE v.workspace_id=$1 AND v.channel = ANY($2::text[]) ORDER BY v.created_at DESC LIMIT 3000`,
    [ws, CHANNELS],
  );
  const seen = new Set<string>();
  const pairs: { ch: string; q: string; a: string }[] = [];
  let skippedPrice = 0;
  for (const r of rows) {
    const qu = String(r.question ?? '').replace(/\s+/g, ' ').trim();
    const an = String(r.answer ?? '').replace(/\s+/g, ' ').trim();
    if (!qu || !an) continue;
    if (!/[\p{L}]{3,}/u.test(qu)) continue; // yalnız emoji/işaret
    if (qu.length < 8 || /^teşekkür|^tesekkur/i.test(an)) continue; // soru olmayan kısa yorum
    if (PRICE.test(qu) || PRICE.test(an)) { skippedPrice++; continue; }
    const k = norm(qu).slice(0, 80);
    if (seen.has(k)) continue;
    seen.add(k);
    pairs.push({ ch: r.channel, q: qu.slice(0, 300), a: an.slice(0, 400) });
    if (pairs.length >= 400) break;
  }
  if (!pairs.length) return { pairs: 0, skippedPrice };
  const text = [
    'Bu belge, sosyal medya yorumlarında müşterilerin sorduğu sorular ve verilen cevaplardan otomatik derlenir.',
    'KURAL: Fiyat bilgisi bu belgede YOKTUR ve buradan fiyat verilmez; fiyat her zaman güncel fiyat listesinden verilir.',
    '',
    ...pairs.map((p) => `SORU (${LABEL[p.ch] ?? p.ch}): ${p.q}\nCEVAP: ${p.a}\n`),
  ].join('\n');
  const ex = await one<any>(`SELECT id, version, raw_text FROM knowledge_sources WHERE workspace_id=$1 AND title=$2 LIMIT 1`, [ws, TITLE]);
  if (ex && ex.raw_text === text) return { pairs: pairs.length, skippedPrice, unchanged: true };
  let id: string, version: number;
  if (ex) {
    const u = await one<any>(`UPDATE knowledge_sources SET raw_text=$2, version=version+1, status='queued', updated_at=now() WHERE id=$1 RETURNING id, version`, [ex.id, text]);
    id = u.id; version = u.version;
  } else {
    const n = await one<any>(`INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,mime_type) VALUES ($1,$2,'faq',$3,'text/plain') RETURNING id, version`, [ws, TITLE, text]);
    id = n.id; version = n.version;
  }
  await enqueue('index_source', { sourceId: id }, { workspaceId: ws, key: `index:${id}:${version}` });
  return { pairs: pairs.length, skippedPrice };
}

registerJob('qa_memory', async () => {
  for (const w of await q<any>(`SELECT DISTINCT v.workspace_id id FROM conversations v JOIN workspaces w ON w.id=v.workspace_id WHERE v.channel = ANY($1::text[]) AND NOT coalesce(w.ai_paused,false)`, [CHANNELS])) {
    await buildQaMemory(w.id).catch((e) => console.error('[qa] hafıza', w.id, e?.message ?? e));
  }
});
// Günde 4 kez (6 saatte bir) yenilenir
export const scheduleQaMemory = () => enqueue('qa_memory', {}, { key: `qamem:${Math.floor(Date.now() / (6 * 3600e3))}`, maxAttempts: 1 }).catch(() => {});
