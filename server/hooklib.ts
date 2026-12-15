// Kanca kütüphanesi (Ferhat, 15.12.2026): içerik üretimi buradaki kalıplardan beslenir.
// - Çalışma alanına özel (markalar karışmaz); hazır plise seti yalnız Plise Perde Gaziantep'e kendiliğinden yüklenir,
//   diğer markalar isterse "Hazır seti yükle" ile alır.
// - Her öneri kartı kütüphaneden 3 alternatif kanca alır; kancalar 5×20 kanca puanıyla puanlanır, 60 altı yeniden yazılır.
// - Dopamin döngüsü: risk → tek büyük soru → ters köşe → bir sonraki döngüyü açan yeni kanca.
// - İçerik kuralları değişmez: videoda fiyat yok, ön ödeme yok, kancalı montaj yalnız cam balkon, gerçek çekim (yapay zekâ reklam videosu yok).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, notFound, idParam } from './http.js';
import { audit } from './settings.js';
import { chat, costUsd } from './ai/provider.js';

export const HOOK_TYPES = [
  { key: 'merak', label: 'Merak boşluğu', criteria: 'Boşluk net, cevap ilk saniyelerde verilmez ama videoda mutlaka kapanır (tıklama tuzağı yok).' },
  { key: 'sonuc', label: 'Sonuç önce', criteria: 'İlk karede bitmiş sonuç (takılmış perde, kapanan balkon); söz somut sonucu ve mümkünse süreyi/sayıyı söyler.' },
  { key: 'problem', label: 'Problem', criteria: 'İzleyicinin yaşadığı tanıdık durum; korku yok, "çözümü var" tonu; çözüm videoda gösterilir.' },
  { key: 'beklenti_kirma', label: 'Beklenti kırma / ters köşe', criteria: 'Yaygın bir inancı düzeltir ya da beklenmeyeni gösterir; iddia videoda kanıtlanır.' },
  { key: 'hikaye_otorite', label: 'Hikâye / otorite', criteria: 'Gerçek bir an (atölye, sipariş, müşteri evi); usta özgüveni; uydurma olay yok.' },
  { key: 'meydan_okuma', label: 'Meydan okuma / süre', criteria: 'İzleyiciyi tahmine davet eder; süre/sonuç ekranda gerçekten gösterilir.' },
  { key: 'sayi', label: 'Sayı / liste', criteria: 'Net sayı (2 hata, 3 soru); her madde kısa ve videoda sırayla gösterilir.' },
] as const;
export type HookType = (typeof HOOK_TYPES)[number]['key'];
export const HOOK_TYPE_KEYS = HOOK_TYPES.map((t) => t.key) as [HookType, ...HookType[]];
export const typeLabel = (k: string) => HOOK_TYPES.find((t) => t.key === k)?.label ?? k;

export const CRITERIA = [
  { key: 'netlik', label: 'Netlik' },
  { key: 'duygu', label: 'Duygu' },
  { key: 'kirilma', label: 'Kırılma' },
  { key: 'onem', label: 'Önem / bedel' },
  { key: 'vaat', label: 'Vaat' },
] as const;
export type Parts = Record<(typeof CRITERIA)[number]['key'], number>;
export const PASS = 60;

export const TAGS: Record<string, RegExp> = {
  cam_balkon: /cam balkon|balkon/i,
  delmesiz: /delme|delmed|vidasız|vidasiz|kancal|yapıştır|yapistir/i,
  olcu: /ölç|olcu|olcü|milim/i,
  kargo_avrupa: /kargo|avrupa|almanya|yurt ?dışı|yurtdisi|şehre|sehre|gönder|koli/i,
  atolye: /atölye|atolye|üretim|uretim|dikim|usta/i,
  gaziantep: /gaziantep|antep/i,
  montaj: /montaj|tak(ıl|il|ma|ar|tı|ti|ıyor|iyor)|kurulum/i,
  kumas: /kumaş|kumas|renk|yıka|yika|gramaj|leke/i,
  gunes_isi: /güneş|gunes|sıcak|sicak|fırın|firin|ısı|isi |yalıtım|yalitim|serin/i,
};
export const tagsOf = (text: string) => Object.entries(TAGS).filter(([, re]) => re.test(text)).map(([k]) => k);

// ---------- Kurallar ----------
/** İçerik kuralı ihlalleri: bulunan her ihlal kancayı geçersiz kılar (puan en fazla 40, yeniden yazılır). */
export function violations(text: string): string[] {
  const t = String(text ?? '');
  const out: string[] = [];
  if (/\d[\d.,]*\s*(tl|₺|lira)\b|fiyat|ücret|ucret|indirim|kampanya|kaç para|kac para/i.test(t)) out.push('fiyat');
  if (/ön ?ödeme|on ?odeme|peşin öde|pesin ode|kapora|iban/i.test(t)) out.push('ön ödeme');
  if (/^\s*(merhaba|selam|herkese|iyi günler|arkadaşlar)/i.test(t) || /bugün size/i.test(t)) out.push('selamla açılış');
  if (/kancal/i.test(t) && /pencere|pvc|pimapen|kapı/i.test(t) && !/cam balkon/i.test(t)) out.push('kancalı montaj yalnız cam balkon');
  if (/yapay zek|sihirbaz|kronometre|gerçek süre|\btest\b/i.test(t)) out.push('yapay zekâ dili');
  if (/tehlike|sakın|eyvah|felaket|korkunç|pişman olursun/i.test(t)) out.push('korkuyla satış');
  if (/son \d+ (ürün|adet|kişi)|stoklar tükeniyor/i.test(t)) out.push('sahte kıtlık');
  return out;
}

const cap = (n: number) => Math.max(0, Math.min(20, Math.round(n)));
/** 5×20 kanca puanı (sezgisel): yapay zekâ puanı yoksa ya da doğrulamak için kullanılır. */
export function scoreHook(text: string): { total: number; parts: Parts; flags: string[] } {
  const t = String(text ?? '').trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  const has = (re: RegExp) => re.test(t);
  const netlik = cap(words === 0 ? 0 : words <= 2 ? 8 : words <= 12 ? 20 : words <= 16 ? 14 : words <= 22 ? 9 : 5);
  const duygu = cap(
    6 +
      (has(/\b(sen|senin|sizin|siz)\b|(n|in|ın|un|ün|en|an)\b.*\?|balkonun|perden|evin|camın|penceren|\?/i) ? 5 : 0) +
      (has(/fırın|yamuk|kiracı|kiracıysan|hayırlı|bıktı|şaşır|herkes|kimse|bilmiyor|sev|keşke|rahat|huzur|yeni ev|bugün|\bilk\b|sence|geçen gün|koca|inanır mısın/i) ? 6 : 0) +
      (has(/!|\bhemen\b|\bbir anda\b/i) ? 3 : 0),
  );
  const kirilma = cap(
    4 +
      (has(/değil|aslında|\bama\b|yanlış|ters|sanıyor|sanılan|gereksiz|kimse|herkes|vidasız|delmeden|duruyor|yırtılır mı|hangisi|mı\?|mi\?/i) ? 9 : 0) +
      (has(/kutu|koli|yıkadım|bir anda|vidasız|tek elle|saniye|\bilk\b|asıl|ayıran|bilmediği|gerçek|koca|fark/i) ? 5 : 0) +
      (has(/\?/) ? 2 : 0),
  );
  const onem = cap(
    6 +
      (has(/hata|yanlış|boşa|yamuk|sarkan|fırın|güneş|sıcak|duvar|delemiyor|kirac|ölçü|bozul|uyumuyor|otur|ışık|leke|almadan|seçerken|ucuz|kalite|asıl|sipariş|yırtıl/i) ? 8 : 0) +
      (tagsOf(t).length ? 6 : 0),
  );
  const vaat = cap(
    4 +
      (has(/nasıl|böyle|şöyle|\bşu\b|bu detay|sebeb|neden|çözüm|otur|takıl|kapat|bitti|tek |doğrusu|fark|kaydet|adım|soru|şey|göster|ayıran|deneyelim|gereken/i) ? 8 : 0) +
      (has(/\d|\b(bir|iki|üç|dört|beş)\b|saniye|dakika|günde|gün\b/i) ? 8 : 0),
  );
  const parts: Parts = { netlik, duygu, kirilma, onem, vaat };
  let total = netlik + duygu + kirilma + onem + vaat;
  const flags = violations(t);
  if (flags.length) total = Math.min(total, 40);
  return { total, parts, flags };
}

/** Yapay zekânın verdiği puanı (5 ölçüt) doğrular; geçersizse null. */
export function parseAiParts(p: any): Parts | null {
  if (!p || typeof p !== 'object') return null;
  const out: any = {};
  for (const c of CRITERIA) {
    const v = Number(p[c.key] ?? p[c.label.toLowerCase()]);
    if (!Number.isFinite(v)) return null;
    out[c.key] = cap(v);
  }
  return out as Parts;
}
const sum = (p: Parts) => p.netlik + p.duygu + p.kirilma + p.onem + p.vaat;

export type ScoredHook = { type: string; text: string; score: number; parts: Parts; flags: string[]; library_id?: string | null; rewritten?: 'ai' | 'kutuphane' | null };
/** Nihai puan: yapay zekâ puanı varsa %60 yapay zekâ + %40 sezgisel (kendini şişirmeyi dengeler); kural ihlali puanı 40'ta keser. */
export function finalScore(text: string, aiParts?: any): { score: number; parts: Parts; flags: string[] } {
  const h = scoreHook(text);
  const ai = parseAiParts(aiParts);
  let score = ai ? Math.round(0.6 * sum(ai) + 0.4 * h.total) : h.total;
  if (h.flags.length) score = Math.min(score, 40);
  return { score, parts: ai ?? h.parts, flags: h.flags };
}

export const fillTemplate = (tpl: string, vars: Record<string, string>) =>
  String(tpl ?? '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '').trim() || '…').replace(/\s+/g, ' ').trim();

// ---------- Hazır plise seti (Plise Perde Gaziantep) ----------
type Preset = { type: HookType; template: string; example: string; rules?: string; tags: string[] };
const R_FIRST = 'İlk kare: insan + ürün + hareket (el perdede). Selam yok, logo yalnız sonda. Ekran yazısı 4-7 kelime, beyaz kutu siyah yazı, yüzü kapatmaz.';
export const PLISE_PRESET: Preset[] = [
  // Merak boşluğu
  { type: 'merak', template: '{konu} hakkında kimsenin söylemediği tek detay', example: 'Plise perdede kimsenin söylemediği tek detay', tags: ['kumas'] },
  { type: 'merak', template: 'Ucuz {urun} ile iyisini ayıran tek şey', example: 'Ucuz plise ile iyisini ayıran tek detay: ip ve aksam', tags: ['atolye', 'kumas'] },
  { type: 'merak', template: '{yer} neden hâlâ {sorun}, biliyor musun?', example: 'Balkonun neden hâlâ yazın fırın gibi, biliyor musun?', tags: ['cam_balkon', 'gunes_isi'] },
  { type: 'merak', template: 'Cam balkonu olan herkesin bildiğini sandığı şey', example: 'Cam balkonu olan herkesin bildiğini sandığı ama bilmediği şey', tags: ['cam_balkon'] },
  // Sonuç önce
  { type: 'sonuc', template: 'Delmeden, {sure} içinde {yer} perde', example: 'Delmeden, bir dakikada cam balkona perde', rules: 'Kancalı (delmesiz) montaj YALNIZ cam balkon; PVC pencere vidalıdır.', tags: ['cam_balkon', 'delmesiz', 'montaj'] },
  { type: 'sonuc', template: 'Bu {yer} bir günde böyle kapandı', example: 'Bu balkonu bir günde böyle kapattık', tags: ['cam_balkon', 'gaziantep', 'montaj'] },
  { type: 'sonuc', template: 'Tek ölçü alışkanlığını değiştir, perden milimi milimine otursun', example: 'Tek ölçü alışkanlığını değiştir, perden milimi milimine otursun', tags: ['olcu'] },
  { type: 'sonuc', template: "Bugün Gaziantep'ten {sayi} şehre perde çıktı", example: "Bugün Gaziantep'ten Avrupa'ya ilk perdemiz çıktı", rules: 'Sayı gerçek olmalı; uydurma rakam yok.', tags: ['kargo_avrupa', 'gaziantep', 'atolye'] },
  // Problem
  { type: 'problem', template: '{yer} yazın fırın gibi oluyorsa sebebi bu', example: 'Cam balkonun yazın fırın gibi oluyorsa sebebi bu', rules: 'Rakamlı yalıtım iddiası yazma.', tags: ['cam_balkon', 'gunes_isi'] },
  { type: 'problem', template: 'Perden hep yamuk kapanıyorsa ölçüyü buradan almışsın', example: 'Perden hep yamuk kapanıyorsa ölçüyü buradan almışsın', tags: ['olcu'] },
  { type: 'problem', template: 'Kiracıysan ve duvarı delemiyorsan bu videoyu kaydet', example: 'Kiracıysan ve duvarı delemiyorsan bu videoyu kaydet', rules: 'Delmesiz çözüm cam balkonda kancalı; pencerede yapıştırma seçeneği varsa onu söyle, kancalı deme.', tags: ['delmesiz', 'cam_balkon'] },
  { type: 'problem', template: 'Uzaktasın, ustan yok: perdeyi kendin ölçüp takabilirsin', example: "Gaziantep'te değilsen ölçüyü kendin al, perde kapına gelsin", tags: ['kargo_avrupa', 'olcu'] },
  // Beklenti kırma / ters köşe
  { type: 'beklenti_kirma', template: 'Bu perde vidasız duruyor', example: 'Bu perde vidasız duruyor. Cam balkonda nasıl?', rules: 'Yalnız cam balkon görüntüsüyle kullan.', tags: ['cam_balkon', 'delmesiz'] },
  { type: 'beklenti_kirma', template: 'Plise perdede herkes {yaygin} soruyor, asıl sorulması gereken bu', example: 'Plise perdede herkes rengi soruyor, asıl sorulması gereken bu', tags: ['kumas'] },
  { type: 'beklenti_kirma', template: '"Ölçüyü usta alsın" tavsiyesi çoğu zaman gereksiz', example: '"Ölçüyü usta alsın" tavsiyesi çoğu zaman gereksiz. Sebebi şu', tags: ['olcu'] },
  { type: 'beklenti_kirma', template: 'Plise perde yırtılır mı? Deneyelim', example: 'Plise perde yırtılır mı? Deneyelim', rules: 'Gerçek çekim; abartılı dayanıklılık iddiası yok.', tags: ['kumas'] },
  // Hikâye / otorite
  { type: 'hikaye_otorite', template: 'Atölyemizde bir {urun} nasıl doğuyor', example: 'Atölyemizde bir plise perde nasıl doğuyor', tags: ['atolye', 'gaziantep'] },
  { type: 'hikaye_otorite', template: "Bugün {ulke}'ya ilk siparişimizi gönderiyoruz", example: "Bugün Almanya'ya ilk siparişimizi gönderiyoruz", rules: 'Yalnız gerçekten olan sipariş için.', tags: ['kargo_avrupa', 'atolye'] },
  { type: 'hikaye_otorite', template: "Geçen gün showroom'da bir müşteri sordu: {soru}", example: "Geçen gün showroom'da bir müşteri sordu: bu perde balkona olur mu?", tags: ['gaziantep'] },
  { type: 'hikaye_otorite', template: 'Bunu bir kez görürsen bir daha yanlış ölçmezsin', example: 'Bunu bir kez görürsen bir daha yanlış ölçmezsin', tags: ['olcu'] },
  // Meydan okuma / süre
  { type: 'meydan_okuma', template: 'Sence bu perde kaç saniyede takılıyor?', example: 'Sence bu perde kaç saniyede takılıyor? Say bakalım', rules: 'Süre ekranda gerçekten gösterilir; kronometre/"gerçek süre" yazısı yok.', tags: ['montaj', 'cam_balkon'] },
  { type: 'meydan_okuma', template: 'Bu kutudan koca bir balkon perdesi çıkacak', example: 'Bu kutudan koca bir balkon perdesi çıkacak', tags: ['kargo_avrupa', 'cam_balkon'] },
  { type: 'meydan_okuma', template: 'Hangisi? {a} mı {b} mi?', example: 'Kancalı mı, vidalı mı? Sen hangisindensin?', rules: 'Kancalı yalnız cam balkon için karşılaştırılır.', tags: ['montaj', 'cam_balkon'] },
  { type: 'meydan_okuma', template: 'Aynı pencere, iki farklı seri. Farkı görüyor musun?', example: 'Aynı pencere, iki farklı seri. Farkı görüyor musun?', tags: ['kumas'] },
  // Sayı / liste
  { type: 'sayi', template: '{urun} almadan önce şu {sayi} soruyu sor', example: 'Plise perde almadan önce şu 3 soruyu sor', tags: ['kumas'] },
  { type: 'sayi', template: 'Ölçü alırken yapılan {sayi} hata', example: 'Ölçü alırken yapılan 2 hata', tags: ['olcu'] },
  { type: 'sayi', template: 'Cam balkona perde seçerken bakılacak {sayi} şey', example: 'Cam balkona perde seçerken bakılacak 3 şey', tags: ['cam_balkon'] },
  { type: 'sayi', template: 'Kargoyla gelen perdeyi takmanın {sayi} adımı', example: 'Kargoyla gelen perdeyi takmanın 3 adımı', tags: ['kargo_avrupa', 'montaj'] },
];

const isPliseWs = (name: string) => /plise\s*perde\s*gaziantep/i.test(name ?? '');

export async function seedPreset(ws: string, force = false) {
  const done = await one<any>(`SELECT 1 FROM hook_library_seeded WHERE workspace_id=$1`, [ws]);
  if (done && !force) return 0;
  let n = 0;
  for (const p of PLISE_PRESET) {
    const exists = await one<any>(`SELECT 1 FROM hook_library WHERE workspace_id=$1 AND template=$2`, [ws, p.template]);
    if (exists) continue;
    const s = scoreHook(p.example);
    const ty = HOOK_TYPES.find((t) => t.key === p.type)!;
    await q(
      `INSERT INTO hook_library(workspace_id,type,template,example,rules,score_criteria,tags,score) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ws, p.type, p.template, p.example, [R_FIRST, p.rules].filter(Boolean).join(' '), ty.criteria, p.tags, s.total],
    );
    n++;
  }
  await q(`INSERT INTO hook_library_seeded(workspace_id,preset) VALUES ($1,'plise') ON CONFLICT (workspace_id) DO NOTHING`, [ws]);
  return n;
}

/** Plise Perde Gaziantep çalışma alanında hazır set ilk kullanımda kendiliğinden yüklenir; başka markaya yüklenmez. */
export async function ensureSeed(ws: string) {
  const done = await one<any>(`SELECT 1 FROM hook_library_seeded WHERE workspace_id=$1`, [ws]);
  if (done) return;
  const w = await one<any>(`SELECT name FROM workspaces WHERE id=$1`, [ws]);
  if (w && isPliseWs(w.name)) await seedPreset(ws);
}

export async function activeHooks(ws: string) {
  await ensureSeed(ws).catch(() => {});
  return q<any>(`SELECT id,type,template,example,rules,tags,score FROM hook_library WHERE workspace_id=$1 AND is_active ORDER BY type, score DESC NULLS LAST, created_at`, [ws]);
}

/** Konuya en uygun, farklı türden n kanca (etiket eşleşmesi + puan). */
export function pickHooks(lib: any[], topic: string, n = 3, preferType?: string | null) {
  const tg = new Set(tagsOf(topic));
  const ranked = [...lib]
    .map((h) => ({ h, r: (h.tags ?? []).filter((t: string) => tg.has(t)).length * 30 + (h.score ?? 50) + (preferType && h.type === preferType ? 40 : 0) }))
    .sort((a, b) => b.r - a.r);
  const out: any[] = [];
  const types = new Set<string>();
  for (const { h } of ranked) {
    if (out.length >= n) break;
    if (types.has(h.type)) continue;
    types.add(h.type);
    out.push(h);
  }
  for (const { h } of ranked) if (out.length < n && !out.includes(h)) out.push(h);
  return out;
}

/** Üretim istemlerine eklenen kütüphane bloğu (kısa tutulur: tür başına en fazla 3 örnek). */
export async function hookLibraryPrompt(ws: string): Promise<string> {
  const lib = await activeHooks(ws).catch(() => [] as any[]);
  const byType = HOOK_TYPES.map((t) => {
    const xs = lib.filter((h) => h.type === t.key).slice(0, 3);
    return xs.length ? `- ${t.key} (${t.label}; 20 puan: ${t.criteria})\n${xs.map((h) => `    • [${h.id}] ${h.example || h.template}${h.rules ? ` — kural: ${String(h.rules).replace(R_FIRST, '').trim().slice(0, 120)}` : ''}`).join('\n')}` : '';
  }).filter(Boolean);
  return [
    'KANCA KÜTÜPHANESİ (markanın kendi onaylı kanca kalıpları; köşeli parantezdeki kimlik library_id):',
    byType.length ? byType.join('\n') : '(Kütüphane boş: 7 türden birini seç: ' + HOOK_TYPE_KEYS.join(', ') + ')',
    'KANCA KURALLARI: her öneri için kütüphaneden FARKLI türde 3 alternatif kanca yaz (konuya uyarlanmış, birebir kopya değil). İlk kare insan + ürün + hareket; selam yok; ekran yazısı 4-7 kelime; korkuyla satış yok; videoda fiyat yok; ön ödeme yok; kancalı (delmesiz) montaj yalnız cam balkon; gerçek çekim (yapay zekâ ile üretilmiş reklam videosu yok).',
    'KANCA PUANI: her kancayı 5 ölçütte 0-20 puanla: netlik, duygu, kirilma (örüntü kırma), onem (bedel/önem), vaat. Toplam 60 altıysa kancayı sen yeniden yaz.',
    'DOPAMİN DÖNGÜSÜ: her senaryo şu iskeleti izler: risk (izleyicinin kaybedeceği/merak ettiği şey) → tek büyük soru → ters köşe (A beklerken B göster) → bir sonraki döngüyü açan yeni kanca (her 3-4 sn bir yeniden kanca).',
  ].join('\n');
}

export const DOPAMIN_KEYS = ['risk', 'soru', 'ters_kose', 'yeni_kanca'] as const;
export function normDopamin(d: any): Record<(typeof DOPAMIN_KEYS)[number], string> | null {
  if (!d || typeof d !== 'object') return null;
  const o: any = {};
  for (const k of DOPAMIN_KEYS) o[k] = String(d[k] ?? d[k.replace('_', '')] ?? '').trim().slice(0, 300);
  return Object.values(o).some(Boolean) ? o : null;
}

/** Yapay zekâdan gelen kanca listesini puanlar; eksikse kütüphaneden tamamlar (toplam 3). */
export function scoreHooks(raw: any, lib: any[], topic: string, fallback: string[] = []): ScoredHook[] {
  const arr: any[] = Array.isArray(raw) ? raw : [];
  const out: ScoredHook[] = [];
  for (const x of arr) {
    const text = String(x?.text ?? x?.kanca ?? '').trim().slice(0, 300);
    if (!text) continue;
    const type = HOOK_TYPE_KEYS.includes(x?.type) ? x.type : 'merak';
    const f = finalScore(text, x?.puan ?? x?.parts);
    const libId = lib.some((h) => h.id === x?.library_id) ? x.library_id : null;
    out.push({ type, text, score: f.score, parts: f.parts, flags: f.flags, library_id: libId, rewritten: null });
    if (out.length >= 3) break;
  }
  for (const t of fallback) {
    if (out.length >= 3) break;
    if (!t || out.some((o) => o.text === t)) continue;
    const f = finalScore(t);
    out.push({ type: 'merak', text: t, score: f.score, parts: f.parts, flags: f.flags, library_id: null, rewritten: null });
  }
  for (const h of pickHooks(lib, topic, 3)) {
    if (out.length >= 3) break;
    if (out.some((o) => o.type === h.type)) continue;
    const text = h.example || fillTemplate(h.template, { konu: topic });
    const f = finalScore(text);
    out.push({ type: h.type, text, score: f.score, parts: f.parts, flags: f.flags, library_id: h.id, rewritten: null });
  }
  return out;
}

/** Puanı 60 altı kancaları yeniden yazar: önce tek toplu yapay zekâ çağrısı, olmazsa kütüphanedeki aynı türden en iyi kanca. */
export async function rewriteWeak(ws: string, cards: { topic: string; hooks: ScoredHook[] }[], lib: any[], opts: { ai: boolean }) {
  const weak: { c: number; h: number }[] = [];
  cards.forEach((c, ci) => c.hooks.forEach((h, hi) => { if (h.score < PASS) weak.push({ c: ci, h: hi }); }));
  if (!weak.length) return 0;
  if (opts.ai) {
    const list = weak.slice(0, 12);
    const sys = `Sen kısa video kanca editörüsün. Puanı düşük kancaları yeniden yaz. ${await hookLibraryPrompt(ws)}\nYanıtı YALNIZCA JSON dizi olarak ver: [{"i":0,"text":"","puan":{"netlik":0,"duygu":0,"kirilma":0,"onem":0,"vaat":0}}]`;
    const user = list.map((w, i) => `${i}. Konu: ${cards[w.c].topic} · tür: ${cards[w.c].hooks[w.h].type} · eski kanca: "${cards[w.c].hooks[w.h].text}" (puan ${cards[w.c].hooks[w.h].score}${cards[w.c].hooks[w.h].flags.length ? ', ihlal: ' + cards[w.c].hooks[w.h].flags.join(', ') : ''})`).join('\n');
    try {
      const r = await chat(sys, user, { maxTokens: 1500 });
      await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
        ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
      ]).catch(() => {});
      const s = r.text.indexOf('['), e = r.text.lastIndexOf(']');
      const arr = s >= 0 && e > s ? JSON.parse(r.text.slice(s, e + 1)) : [];
      for (const x of Array.isArray(arr) ? arr : []) {
        const w = list[Number(x?.i)];
        const text = String(x?.text ?? '').trim().slice(0, 300);
        if (!w || !text) continue;
        const f = finalScore(text, x?.puan);
        const old = cards[w.c].hooks[w.h];
        if (f.score > old.score) cards[w.c].hooks[w.h] = { ...old, text, score: f.score, parts: f.parts, flags: f.flags, rewritten: 'ai' };
      }
    } catch { /* kütüphane yedeğine düşer */ }
  }
  let n = 0;
  for (const w of weak) {
    const card = cards[w.c];
    const h = card.hooks[w.h];
    if (h.score >= PASS) { n++; continue; }
    const used = new Set(card.hooks.map((x) => x.library_id).filter(Boolean));
    const cand = pickHooks(lib.filter((x) => !used.has(x.id)), card.topic, 7, h.type)
      .map((x) => ({ x, text: x.example || fillTemplate(x.template, { konu: card.topic }) }))
      .map((o) => ({ ...o, f: finalScore(o.text) }))
      .filter((o) => o.f.score >= PASS && !card.hooks.some((k) => k.text === o.text))
      .sort((a, b) => (a.x.type === h.type ? -1 : 0) - (b.x.type === h.type ? -1 : 0) || b.f.score - a.f.score)[0];
    if (cand) { card.hooks[w.h] = { type: cand.x.type, text: cand.text, score: cand.f.score, parts: cand.f.parts, flags: cand.f.flags, library_id: cand.x.id, rewritten: 'kutuphane' }; n++; }
  }
  for (const c of cards) c.hooks.sort((a, b) => b.score - a.score);
  return n;
}

export async function markUsed(ws: string, hooks: ScoredHook[]) {
  const ids = hooks.map((h) => h.library_id).filter(Boolean);
  if (ids.length) await q(`UPDATE hook_library SET uses=uses+1 WHERE workspace_id=$1 AND id = ANY($2::uuid[])`, [ws, ids]).catch(() => {});
}

// ---------- API ----------
const Body = z.object({
  type: z.enum(HOOK_TYPE_KEYS),
  template: z.string().trim().min(3).max(300),
  example: z.string().trim().max(300).optional().nullable(),
  rules: z.string().trim().max(600).optional().nullable(),
  score_criteria: z.string().trim().max(400).optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  is_active: z.boolean().optional(),
});

export async function registerHookLibrary(app: FastifyInstance) {
  app.get('/api/ws/hooks', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    await ensureSeed(ctx.workspaceId).catch(() => {});
    const items = await q<any>(`SELECT * FROM hook_library WHERE workspace_id=$1 ORDER BY type, score DESC NULLS LAST, created_at`, [ctx.workspaceId]);
    const seeded = !!(await one<any>(`SELECT 1 FROM hook_library_seeded WHERE workspace_id=$1`, [ctx.workspaceId]));
    return { types: HOOK_TYPES, criteria: CRITERIA, tags: Object.keys(TAGS), pass: PASS, seeded, items };
  });
  app.post('/api/ws/hooks', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = Body.parse(req.body);
    const s = scoreHook(b.example || b.template);
    if (s.flags.length) throw bad(`Kanca kurala aykırı: ${s.flags.join(', ')}.`);
    const r = await one<any>(
      `INSERT INTO hook_library(workspace_id,type,template,example,rules,score_criteria,tags,score,is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [ctx.workspaceId, b.type, b.template, b.example ?? null, b.rules ?? null, b.score_criteria ?? HOOK_TYPES.find((t) => t.key === b.type)!.criteria, b.tags ?? tagsOf(`${b.template} ${b.example ?? ''}`), s.total, b.is_active ?? true],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'hooks.create', targetId: r.id });
    return r;
  });
  app.patch('/api/ws/hooks/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = Body.partial().parse(req.body);
    const cur = await one<any>(`SELECT * FROM hook_library WHERE id=$1 AND workspace_id=$2`, [idParam(req), ctx.workspaceId]);
    if (!cur) throw notFound();
    const n = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
    const s = scoreHook(n.example || n.template);
    if (s.flags.length) throw bad(`Kanca kurala aykırı: ${s.flags.join(', ')}.`);
    const r = await one<any>(
      `UPDATE hook_library SET type=$3,template=$4,example=$5,rules=$6,score_criteria=$7,tags=$8,is_active=$9,score=$10,updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING *`,
      [cur.id, ctx.workspaceId, n.type, n.template, n.example, n.rules, n.score_criteria, n.tags ?? [], n.is_active, s.total],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'hooks.update', targetId: cur.id });
    return r;
  });
  app.delete('/api/ws/hooks/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const r = await one(`DELETE FROM hook_library WHERE id=$1 AND workspace_id=$2 RETURNING id`, [idParam(req), ctx.workspaceId]);
    if (!r) throw notFound();
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'hooks.delete', targetId: idParam(req) });
    return { ok: true };
  });
  app.post('/api/ws/hooks/seed', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const n = await seedPreset(ctx.workspaceId, true);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'hooks.seed', meta: { added: n } });
    return { added: n };
  });
  app.post('/api/ws/hooks/score', async (req) => {
    await wsAuth(req, 'content.read');
    const b = z.object({ text: z.string().trim().min(1).max(300) }).parse(req.body);
    const s = scoreHook(b.text);
    return { ...s, pass: s.total >= PASS };
  });
}
