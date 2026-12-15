// Kendi kendine öğrenme ve "yalnız kritik olanı sor" süzgeci (Ferhat'ın talebi, 13.12.2026).
// Eskiden her görev en çok 5 "bilgi önerisi" üretip hepsini onaya düşürüyordu; kuyruk yüzlerce maddeye çıkıyordu.
// Yeni düzen:
//  - Kritik olmayan öneri (yanıt kalıbı, üslup, içerik fikri, genel tavsiye) sahibine SORULMAZ; 'auto' durumuyla öğrenme günlüğünde kalır.
//  - Kritik konu (fiyat, garanti, teslim, ödeme, iade, hizmet bölgesi, üretim sınırı) sahibine SORU olarak gider.
//  - Aynı konu tekrar gelirse yeni madde açılmaz; mevcut sorunun "kaç kez gündeme geldi" sayacı artar.
//  - Sahibi cevap yazınca cevap marka hafızasına eklenir ve yapay zekâ ondan sonra o cevabı kullanır.
//  - Daha önce cevaplanmış ya da "gerek yok" denmiş konu yeniden sorulmaz.
import { q, one } from './db.js';
import { enqueue, registerJob } from './jobs.js';

const fold = (t: string) => t.toLocaleLowerCase('tr').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ı/g, 'i');
// Sahibinin karar vermesi gereken konular
const CRITICAL = /fiyat|ucret|\btl\b|indirim|kampanya|garanti|iade|degisim|teslim|kargo|kac gun|is gunu|odeme|taksit|kapida|havale|ilce|bolge|kapsam|kesif|maksimum|minimum|en fazla|en az|sinir|limit|uretile|uretim|stok|yasal|sozlesme|fatura|sorumluluk/;
// Yapay zekânın kendi işi: sahibine sorulmaz
const SELF = /kalip|kalib|sablon|ornek cevap|ornek yanit|yanit metni|cevap metni|taslak|uslup|\bton\b|icerik fikri|kanca|hook|senaryo|paylasim|baslik|aciklama metni|hashtag|etiket|emoji/;
export function isCritical(text: string) {
  const f = fold(text);
  if (SELF.test(f)) return false;
  return CRITICAL.test(f);
}
const STOP = new Set(['icin', 'olarak', 'eklenmeli', 'eklensin', 'bilgi', 'bilgisi', 'tabanina', 'hafizaya', 'dogrulanmis', 'guncel', 'nasil', 'hangi', 'veya', 'gibi', 'olan', 'ilgili', 'musteri', 'musteriye', 'gerekli', 'gerekiyor', 'belirtilmeli', 'netlestirilmeli', 'eklenebilir', 'marka', 'kaynak', 'listesi']);
const tokens = (t: string) => new Set(fold(t).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 6)));
/** İki öneri aynı konuyu mu söylüyor? (ortak kök oranı) */
export function sameTopic(a: string, b: string) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return false;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size) >= 0.6 && inter >= 2;
}

type Runner = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
/** Görevden gelen bilgi önerisini kaydeder: kritik değilse günlüğe, kritikse (ve yeni bir konuysa) sahibine soru olarak. */
export async function recordSuggestion(c: Runner, ws: string, refId: string | null, text: string, taskId: string | null, requestedBy: string | null) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < 8) return 'skipped' as const;
  const ins = (status: string, payload: any) =>
    c.query(`INSERT INTO approvals(workspace_id,kind,ref_id,summary,payload,requested_by,status) VALUES ($1,'knowledge_suggestion',$2,$3,$4,$5,$6)`, [ws, refId, t.slice(0, 300), JSON.stringify(payload), requestedBy, status]);
  if (!isCritical(t)) {
    await ins('auto', { text: t, from_task: taskId, critical: false, triaged: true });
    return 'auto' as const;
  }
  const prior = (await c.query(`SELECT id, status, payload FROM approvals WHERE workspace_id=$1 AND kind='knowledge_suggestion' AND status IN ('pending','approved','rejected') ORDER BY created_at DESC LIMIT 400`, [ws])).rows;
  const hit = prior.find((p) => sameTopic(String(p.payload?.text ?? ''), t));
  if (hit) {
    if (hit.status === 'pending') await c.query(`UPDATE approvals SET payload = payload || $2::jsonb WHERE id=$1`, [hit.id, JSON.stringify({ count: Number(hit.payload?.count ?? 1) + 1, last_seen: new Date().toISOString() })]);
    return hit.status === 'pending' ? ('counted' as const) : ('known' as const);
  }
  await ins('pending', { text: t, from_task: taskId, critical: true, triaged: true, count: 1 });
  return 'asked' as const;
}

/** Birikmiş (eski düzenden kalan) önerileri ayıklar: kritik olmayanlar günlüğe, kritiklerde aynı konu tek soruda birleşir. Hiçbir kayıt silinmez. */
export async function triageBacklog(ws: string) {
  const rows = await q<any>(`SELECT id, payload FROM approvals WHERE workspace_id=$1 AND kind='knowledge_suggestion' AND status='pending' AND coalesce(payload->>'triaged','') <> 'true' ORDER BY created_at`, [ws]);
  if (!rows.length) return { seen: 0, asked: 0, auto: 0, merged: 0 };
  const kept: { id: string; text: string; count: number }[] = (await q<any>(`SELECT id, payload FROM approvals WHERE workspace_id=$1 AND kind='knowledge_suggestion' AND status='pending' AND payload->>'triaged'='true'`, [ws])).map((r) => ({ id: r.id, text: String(r.payload?.text ?? ''), count: Number(r.payload?.count ?? 1) }));
  const decided = (await q<any>(`SELECT payload FROM approvals WHERE workspace_id=$1 AND kind='knowledge_suggestion' AND status IN ('approved','rejected') ORDER BY created_at DESC LIMIT 400`, [ws])).map((r) => String(r.payload?.text ?? ''));
  let auto = 0, merged = 0, asked = 0;
  for (const r of rows) {
    const text = String(r.payload?.text ?? '').trim();
    const toAuto = async (extra: any) => q(`UPDATE approvals SET status='auto', decided_at=now(), payload = payload || $2::jsonb WHERE id=$1`, [r.id, JSON.stringify({ triaged: true, ...extra })]);
    if (!text || !isCritical(text)) { await toAuto({ critical: false }); auto++; continue; }
    if (decided.some((d) => sameTopic(d, text))) { await toAuto({ critical: true, already_decided: true }); merged++; continue; }
    const dup = kept.find((k) => sameTopic(k.text, text));
    if (dup) {
      dup.count++;
      await q(`UPDATE approvals SET payload = payload || $2::jsonb WHERE id=$1`, [dup.id, JSON.stringify({ count: dup.count })]);
      await toAuto({ critical: true, merged_into: dup.id });
      merged++;
      continue;
    }
    await q(`UPDATE approvals SET payload = payload || $2::jsonb WHERE id=$1`, [r.id, JSON.stringify({ triaged: true, critical: true, count: 1 })]);
    kept.push({ id: r.id, text, count: 1 });
    asked++;
  }
  return { seen: rows.length, asked, auto, merged };
}

registerJob('approvals_triage', async () => {
  // Süzgeç kuralı değişince, bekleyen sorular yeniden değerlendirilir (kritik olmaktan çıkan günlüğe alınır)
  for (const r of await q<any>(`SELECT id, payload FROM approvals WHERE kind='knowledge_suggestion' AND status='pending' AND payload->>'triaged'='true'`))
    if (!isCritical(String(r.payload?.text ?? ''))) await q(`UPDATE approvals SET status='auto', decided_at=now(), payload = payload || '{"critical":false,"retriaged":true}'::jsonb WHERE id=$1`, [r.id]);
  for (const w of await q<any>(`SELECT DISTINCT workspace_id id FROM approvals WHERE kind='knowledge_suggestion' AND status='pending' AND coalesce(payload->>'triaged','') <> 'true'`)) {
    const r = await triageBacklog(w.id).catch((e) => ({ error: String(e?.message ?? e) }));
    console.log('[öğrenme] ayıklama', w.id, JSON.stringify(r));
  }
});
export async function scheduleTriage() {
  await enqueue('approvals_triage', {}, { key: `aptriage:${Math.floor(Date.now() / 3600000)}`, maxAttempts: 1 }).catch(() => {});
}
/** Sahibinin cevabı marka hafızasına yazılacak metin */
export const answerNote = (topic: string, answer: string) => `KONU: ${topic.trim()}\nİŞLETME SAHİBİNİN CEVABI: ${answer.trim()}`;
void one;
