import { z } from 'zod';
import { CAPTION_MARK } from './caption.js';
import { unnumberedIdea } from './ppg-series.js';
import type { ScoredHook } from './hooklib.js';

export const GOALS = ['izlenme', 'paylasim', 'kaydetme'] as const;
export type Goal = typeof GOALS[number];
export const targets = {
  izlenme: { label: 'İzlenme', metric: 'izlenme', tip: 'İlk karede görsel bilmece kur. Sonunda cevabı göster ve tek bir tahmin sorusu sor.' },
  paylasim: { label: 'Paylaşım', metric: '1.000 erişim başına paylaşım', tip: 'İki kişinin birlikte verdiği bir ev kararını çöz. Sonunda videoyu ilgili kişiye göndermeyi öner.' },
  kaydetme: { label: 'Kaydetme', metric: '1.000 erişim başına kaydetme', tip: 'Alışveriş anında tekrar bakılacak bir karşılaştırma göster. Sonunda kaydetmeyi öner.' },
};

// İçerik stüdyosu oturumun yetkili çalışma alanına aittir. Instagram sadece isteğe bağlı ölçüm kaynağıdır.
export function ppgName(name: unknown) {
  return typeof name === 'string' && name.normalize('NFC').trim().toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/\s+/g, ' ') === 'plise perde gaziantep';
}
export const PPG_HANDLE = 'pliseperde.gaziantep';
const ppgHandle = (v: unknown) => typeof v === 'string' && v.trim().replace(/^@/, '').toLowerCase() === PPG_HANDLE;
export type MetricAccount = { id: string; username: string | null; status: string | null };
export function ppgMetricAccount(rows: MetricAccount[]): string | null {
  const matches = rows.filter(a => ppgHandle(a.username) && a.status === 'connected');
  return matches.length === 1 ? matches[0].id : null;
}

export type Reel = {
  username?: string; posted_at?: string | Date; views?: number; reach?: number; shares?: number; saved?: number;
  skip_rate?: number | string; avg_watch_time_s?: number; ai_tags?: { hook_type?: string; topic?: string; hook_text?: string; format?: string };
};
const valid = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const clean = (x: unknown) => typeof x === 'string' ? x.replace(/[\r\n═]/g, ' ').trim().slice(0, 80) : '';
const pct = (s: Reel['skip_rate']) => {
  const v = typeof s === 'string' && /^\d+(\.\d+)?$/.test(s) ? Number(s) : s;
  return valid(v) && v <= 100 ? v : null;
};
const fmt = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
export function benchmarks(reels: Reel[], goal: Goal, now: number) {
  const candidates = reels.flatMap(r => {
    const time = r.posted_at ? new Date(r.posted_at).getTime() : NaN;
    const age = (now - time) / 86400000;
    if (!ppgHandle(r.username) || !Number.isFinite(age) || age < 7 || age > 90) return [];
    const count = goal === 'izlenme' ? r.views : goal === 'paylasim' ? r.shares : r.saved;
    if (!valid(count) || !Number.isSafeInteger(count)) return [];
    // Küçük erişimlerde tek bir paylaşımın sıralamayı bozmasını sınırla.
    const value = goal === 'izlenme' ? count : valid(r.reach) && r.reach >= 500 ? count * 1000 / r.reach : null;
    if (value === null) return [];
    return [{ value, hookType: clean(r.ai_tags?.hook_type), date: new Date(time).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' }),
      topic: clean(r.ai_tags?.topic), hook: clean(r.ai_tags?.hook_text), format: clean(r.ai_tags?.format),
      skip: valid(r.views) && r.views >= 500 ? pct(r.skip_rate) : null, watch: valid(r.avg_watch_time_s) ? r.avg_watch_time_s : null }];
  }).sort((a,b) => b.value - a.value);
  const size = candidates.length;
  const mid = Math.floor(size / 2);
  const median = size < 5 ? null : size % 2 ? candidates[mid].value : (candidates[mid - 1].value + candidates[mid].value) / 2;
  const refs = median && median > 0 ? candidates.filter(r => (r.topic || r.hook) && r.value >= median * 1.5)
    .slice(0, 12).map((r,i) => ({ ...r, id: 'R' + (i+1),
      evidence: r.date + ' · ' + (r.topic || r.hook) + ' · ' + fmt(r.value) + ' ' + targets[goal].metric +
        ' · medyan ' + fmt(median) + ' (' + size + ' video, 7–90 gün). Konu etiketi YZ tahmini.' })) : [];
  const groups = new Map<string, number[]>();
  for (const r of candidates) {
    if (!r.hookType || r.skip == null) continue;
    const group = groups.get(r.hookType) ?? [];
    group.push(r.skip);
    groups.set(r.hookType, group);
  }
  const openings = [...groups].filter(([,v]) => v.length >= 5).map(([type,v]) => {
    v.sort((a,b) => a-b);
    const m = Math.floor(v.length / 2);
    return { type, n: v.length, medianSkipPercent: v.length % 2 ? v[m] : (v[m-1] + v[m]) / 2 };
  }).sort((a,b) => a.medianSkipPercent - b.medianSkipPercent);
  return { size, median, refs, openings: openings.length >= 2 ? openings : [] };
}
type Bench = ReturnType<typeof benchmarks>;

const words = (s: string) => s.trim().split(/\s+/).length;
const line = (len: number, limit = len) => z.string().trim().min(2).max(len)
  .refine(s => !/[\r\n═]/.test(s) && words(s) <= limit);
const scene = (limit: number) => z.object({ shot: line(150), say: line(160, limit), screen: line(65, 6) });
const schema = z.object({
  topic: line(120), reference: z.string().trim().max(16).optional(), audience: line(140), props: line(140),
  format: line(70), hooks: z.array(z.object({
    type: z.enum(['merak','sonuc','problem','beklenti_kirma','hikaye_otorite','meydan_okuma','sayi']),
    text: line(90, 6), library_id: z.string().max(60).optional(), puan: z.unknown().optional(),
  })).length(3),
  box: line(65, 6), first: line(150), setup: scene(11), proof: scene(20), end: scene(8),
  why: line(300), caption: z.string().trim().min(10).max(1500),
});
export type Draft = z.infer<typeof schema>;
export const keyOf = (s: string) => s.normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();
const blocked = (s: string) => /═|₺|\d[\d.,]*\s*(?:tl\b|lira|%|derece)|%\s*\d|honeycomb|fiyat|kampanya|indirim|garanti|ön ödeme|kapora|kesin viral|milyon.*izlen|\+?90\s*5\d{2}|https?:\/\//iu.test(s.toLocaleLowerCase('tr-TR'));
export function readDraft(input: unknown) {
  const parsed = schema.safeParse(unnumberedIdea(input));
  if (!parsed.success) return null;
  const d = parsed.data;
  if (!keyOf(d.topic) || new Set(d.hooks.map(h => h.type)).size !== 3 || new Set(d.hooks.map(h => keyOf(h.text))).size !== 3) return null;
  if (new Set([d.first, d.setup.shot, d.proof.shot, d.end.shot].map(keyOf)).size < 3) return null;
  if (blocked(JSON.stringify(d)) || d.hooks.some(h => /[“”]/.test(h.text))) return null;
  return d;
}

// A, B ve C aynı görüntüde sınanır. Konuyla ilgisiz bir şablonla açılış değiştirilmez.
export function rankHooks(hooks: ScoredHook[]) {
  const seen = new Set<string>();
  const kinds = new Set<string>();
  return [...hooks].sort((a,b) => b.score - a.score).filter(h => {
    const k = keyOf(h.text);
    if (!k || !Number.isFinite(h.score) || seen.has(k) || kinds.has(h.type) || h.flags.length || h.score < 60 || h.rewritten === 'kutuphane'
      || words(h.text) > 6 || /[\r\n]/.test(h.text) || blocked(h.text)) return false;
    seen.add(k);
    kinds.add(h.type);
    return true;
  });
}
export function plan(d: Draft, hooks: ScoredHook[], goal: Goal, bench: Bench) {
  if (hooks.length !== 3) throw new Error('Üç farklı açılış gerekli.');
  const ref = bench.refs.find(r => r.id === d.reference);
  const target = targets[goal];
  const evidence = ref?.evidence ?? (bench.refs.length ? 'Bu fikir için eşleşen referans seçilmedi.' :
    'Yeterli karşılaştırma veya etiketli güçlü örnek yok (' + bench.size + ' uygun video).');
  const step = (time: string, s: Draft['setup']) => time + ' sn · ' + s.shot + ' · “' + s.say + '” · Ekran — ' + s.screen;
  const flow = [
    step('0–2', { shot: d.first, say: hooks[0].text, screen: d.box.toLocaleUpperCase('tr-TR') }),
    step('2–7', d.setup), step('7–16', d.proof), step('16–20', d.end),
    'Hazırlık · ' + d.props,
    'İzleyici · ' + d.audience,
    'Kurgu · İlk hareketten başla. Ürün sesini koru, ürün detayına yaklaş, altyazı ekle. Son kareyi başa bağla.',
    ...(bench.openings.length ? ['Geçmiş açılışlar · ' + bench.openings.slice(0,3).map(o =>
      o.type.replace(/_/g, ' ') + ' %' + fmt(o.medianSkipPercent) + ' (' + o.n + ' video)').join(', ') +
      ' medyan geçme oranı. Düşük oran daha iyi. Türler YZ tahmini.'] : []),
    'Ölçüm · 24 ve 72 saat sonra ' + target.metric + ' değerini, geçme oranını ve ortalama izleme süresini aynı yaştaki videolarla karşılaştır.',
  ].join('\n');
  return {
    topic: d.topic, kind: ref ? 'kanitli' : 'deney', evidence, flow, hooks, why: d.why, caption: d.caption,
    box_a: d.box.toLocaleUpperCase('tr-TR'), format: target.label + ' · ' + d.format, duration_s: 20,
    test_variable: 'Sadece ilk cümle değişsin. Kadraj, başlık ve devamı aynı kalsın.',
    score: hooks[0].score,
  };
}

export function chooseOpening(i: any, index: number) {
  const chosen = i.hooks?.[index]?.text;
  if (!chosen || !i.hook_a || !i.flow?.split('\n')[0].includes('“' + i.hook_a + '”')) throw new Error('Açılış bulunamadı.');
  const flow = i.flow.replace('“' + i.hook_a + '”', () => '“' + chosen + '”');
  return { ...i, hook_a: chosen, hook_b: index === 0 ? i.hook_b : i.hook_a, flow };
}

export function ppgScript(i: any) {
  const script = [
    '🎬 ÇEKİM SENARYOSU (paylaşılmaz)', i.topic + ' · ' + i.format + ' · 20 sn',
    'KANCA A: ' + i.hook_a, 'KANCA B: ' + i.hook_b, 'SARI KUTU A: ' + i.box_a,
    'TEST: ' + i.test_variable, 'KONUŞMA / AKIŞ:', i.flow,
    'NEDEN: ' + i.why, 'Referans durumu · ' + i.evidence,
    'KURALLAR: Gerçek çekim, ekranda beyaz başlık. Ürün detayını, izinleri ve iddiaları yayından önce doğrula.',
  ].join('\n');
  if (script.includes(CAPTION_MARK) || !i.caption?.trim() || i.caption.includes(CAPTION_MARK)) throw new Error('Açıklama sınırı hatalı.');
  return script + '\n\n' + CAPTION_MARK + '\n\n' + i.caption;
}
