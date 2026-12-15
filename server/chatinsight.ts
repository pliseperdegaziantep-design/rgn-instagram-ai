// Site botu sohbetlerinden ucuz, kurala dayalı çıkarım: şehir/ilçe, ürün, ölçüler, fiyat verildi mi, niyet, sonuç.
// Yapay zekâ kullanmaz. Telefon numarası SAKLANMAZ: yalnız "telefon var mı" bilgisi çıkar; özet metninden telefon/e-posta silinir.

export type ChatMsg = { role: 'user' | 'bot' | string; text: string; at?: string };
export type PageKind = 'urun' | 'olcu' | 'ana' | 'diger';
export type Outcome = 'talep' | 'telefon' | 'devir' | 'yanitsiz' | 'bilgi';
export type Insights = {
  v: number;
  city: string | null;
  district: string | null;
  products: string[];
  measures: string[];
  price_given: boolean;
  price_asked: boolean;
  order_intent: boolean;
  has_phone: boolean;
  page_kind: PageKind;
  user_msgs: number;
  ended_on_question: boolean;
  topic: string;
};

export const INSIGHT_VERSION = 1;

export const OUTCOME_LABELS: Record<Outcome, string> = {
  talep: 'Talep oluştu', telefon: 'Telefon bıraktı', devir: 'Ustaya devir', yanitsiz: 'Yanıtsız kaldı', bilgi: 'Bilgi aldı',
};
export const PAGE_LABELS: Record<PageKind, string> = { urun: 'Ürün sayfası', olcu: 'Ölçü sayfası', ana: 'Ana sayfa', diger: 'Diğer sayfa' };

const lower = (s: string) => s.toLocaleLowerCase('tr-TR');

// ---------------------------------------------------------------- yerler
const CITIES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin', 'Aydın', 'Balıkesir', 'Bartın', 'Batman',
  'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne', 'Elazığ',
  'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir', 'Kahramanmaraş',
  'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kilis', 'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa',
  'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Şanlıurfa', 'Siirt', 'Sinop', 'Şırnak', 'Sivas',
  'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak', 'Van', 'Yalova', 'Yozgat', 'Zonguldak',
];
const CITY_ALIASES: Record<string, string> = { antep: 'Gaziantep', urfa: 'Şanlıurfa', maraş: 'Kahramanmaraş', afyon: 'Afyonkarahisar', izmit: 'Kocaeli', adapazarı: 'Sakarya', antakya: 'Hatay', icel: 'Mersin', içel: 'Mersin' };
// İlçe -> il (Gaziantep tamamı + sık geçen büyükşehir ilçeleri). Belirsiz ilçe adları (ör. Merkez) yok.
const DISTRICTS: Record<string, string> = {
  Şahinbey: 'Gaziantep', Şehitkamil: 'Gaziantep', Oğuzeli: 'Gaziantep', Nizip: 'Gaziantep', İslahiye: 'Gaziantep', Nurdağı: 'Gaziantep', Araban: 'Gaziantep', Yavuzeli: 'Gaziantep', Karkamış: 'Gaziantep',
  Kadıköy: 'İstanbul', Üsküdar: 'İstanbul', Beşiktaş: 'İstanbul', Şişli: 'İstanbul', Bakırköy: 'İstanbul', Ataşehir: 'İstanbul', Maltepe: 'İstanbul', Pendik: 'İstanbul',
  Ümraniye: 'İstanbul', Beylikdüzü: 'İstanbul', Esenyurt: 'İstanbul', Başakşehir: 'İstanbul', Bahçelievler: 'İstanbul', Bağcılar: 'İstanbul', Küçükçekmece: 'İstanbul', Avcılar: 'İstanbul',
  Sarıyer: 'İstanbul', Beykoz: 'İstanbul', Eyüpsultan: 'İstanbul', Sancaktepe: 'İstanbul', Sultanbeyli: 'İstanbul', Tuzla: 'İstanbul', Çekmeköy: 'İstanbul', Büyükçekmece: 'İstanbul',
  Çankaya: 'Ankara', Keçiören: 'Ankara', Yenimahalle: 'Ankara', Etimesgut: 'Ankara', Sincan: 'Ankara', Mamak: 'Ankara', Gölbaşı: 'Ankara', Pursaklar: 'Ankara',
  Karşıyaka: 'İzmir', Bornova: 'İzmir', Buca: 'İzmir', Bayraklı: 'İzmir', Çiğli: 'İzmir', Gaziemir: 'İzmir', Narlıdere: 'İzmir', Urla: 'İzmir', Çeşme: 'İzmir',
  Nilüfer: 'Bursa', Osmangazi: 'Bursa', Yıldırım: 'Bursa', Muratpaşa: 'Antalya', Konyaaltı: 'Antalya', Kepez: 'Antalya', Alanya: 'Antalya', Manavgat: 'Antalya',
  Seyhan: 'Adana', Çukurova: 'Adana', Yüreğir: 'Adana', Selçuklu: 'Konya', Meram: 'Konya', Karatay: 'Konya', Melikgazi: 'Kayseri', Kocasinan: 'Kayseri', Talas: 'Kayseri',
  Mezitli: 'Mersin', Toroslar: 'Mersin', Tarsus: 'Mersin', İskenderun: 'Hatay', Gebze: 'Kocaeli', Darıca: 'Kocaeli', Siverek: 'Şanlıurfa', Haliliye: 'Şanlıurfa', Eyyübiye: 'Şanlıurfa',
  Onikişubat: 'Kahramanmaraş', Dulkadiroğlu: 'Kahramanmaraş', Elbistan: 'Kahramanmaraş', Kadirli: 'Osmaniye', Kızıltepe: 'Mardin', Kayapınar: 'Diyarbakır', 
};
// Türkçe ek: "İstanbul'da", "istanbulda", "Gaziantep'ten", "ankaradayım" ...
const SUFFIX = `(?:'|’)?(?:da|de|ta|te|dan|den|tan|ten|a|e|ya|ye|ı|i|u|ü|yı|yi|daki|deki|taki|teki|dayım|deyim|tayım|teyim|dayız|deyiz|lı|li|lu|lü|lıyım|liyim)?`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function placeRe(names: string[]) {
  return new RegExp(`(?<![\\p{L}\\d])(${names.map((n) => esc(lower(n))).sort((a, b) => b.length - a.length).join('|')})${SUFFIX}(?![\\p{L}])`, 'u');
}
const CITY_INDEX = new Map<string, string>([...CITIES.map((c) => [lower(c), c] as [string, string]), ...Object.entries(CITY_ALIASES)]);
const CITY_RE = placeRe([...CITY_INDEX.keys()]);
const DISTRICT_INDEX = new Map<string, [string, string]>(Object.entries(DISTRICTS).map(([d, c]) => [lower(d), [d, c]]));
const DISTRICT_RE = placeRe([...DISTRICT_INDEX.keys()]);

export function detectPlace(text: string): { city: string | null; district: string | null } {
  const t = lower(text);
  const d = DISTRICT_RE.exec(t);
  const c = CITY_RE.exec(t);
  const district = d ? DISTRICT_INDEX.get(d[1])! : null;
  const city = c ? CITY_INDEX.get(c[1])! : district ? district[1] : null;
  return { city, district: district && (!city || district[1] === city) ? district[0] : null };
}

// ---------------------------------------------------------------- ürünler
const PRODUCTS: [RegExp, string][] = [
  [/nova\s*prem[iı]um/u, 'Nova Premium'],
  [/(?<![\p{L}])nova(?!\s*prem)/u, 'Nova'],
  [/neo\s*fash[iı]on/u, 'Neo Fashion'],
  [/nano\s*clean/u, 'Nano Clean'],
  [/nano\s*[iı]nsulat[iı]on/u, 'Nano Insulation'],
  [/nano\s*pro(?![\p{L}])/u, 'Nano Pro'],
  [/honey\s*com[bp]|petek/u, 'Honeycomp'],
  [/s[iı]nekl[iı]k/u, 'Sineklik'],
];
export function detectProducts(text: string): string[] {
  const t = lower(text);
  return PRODUCTS.filter(([re]) => re.test(t)).map(([, n]) => n);
}

// ---------------------------------------------------------------- telefon / maskeleme
const PHONE_RE = /(?:\+?90[\s-]?)?0?\s?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/;
const PHONE_RE_G = /(?:\+?90[\s-]?)?0?\s?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}|\+?\d[\d\s().-]{8,}\d/g;
/** Metindeki TR cep numarası; yalnız rakamlar (905xxxxxxxxx) ya da null. */
export function findPhone(text: string): string | null {
  const m = text.replace(/[()]/g, ' ').replace(/\s+/g, ' ').match(PHONE_RE);
  if (!m) return null;
  const d = m[0].replace(/\D/g, '');
  const local = d.slice(-10);
  return /^5\d{9}$/.test(local) ? '90' + local : null;
}
/** Telefon, e-posta ve bağlantıları metinden siler. */
export function maskPersonal(text: string) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-posta]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[bağlantı]')
    .replace(PHONE_RE_G, '[telefon]');
}

// ---------------------------------------------------------------- ölçüler
const num = (s: string) => s.replace(',', '.').replace(/\.0$/, '');
const N = '(\\d{2,3}(?:[.,]\\d)?)';
export function detectMeasures(text: string): string[] {
  let t = lower(maskPersonal(text)).replace(/×|\*/g, 'x');
  const out: string[] = [];
  const take = (re: RegExp, fmt: (m: RegExpExecArray) => string) => {
    t = t.replace(re, (...a: any[]) => {
      const m = a.slice(0, -2) as unknown as RegExpExecArray;
      const v = fmt(m);
      if (v && !out.includes(v)) out.push(v);
      return ' ';
    });
  };
  // "6 kanat 49 cm", "6 adet kanat 49x150", "5 kanat 47"
  take(new RegExp(`(\\d{1,2})\\s*(?:adet\\s*)?(kanat|cam|pencere|parça|panel)[\\p{L}]*\\s*(?:var\\s*)?(?:,|:|-)?\\s*(?:her\\s*biri\\s*|eni\\s*|en\\s*)?${N}\\s*(?:cm)?(?:\\s*x\\s*${N}\\s*(?:cm)?)?`, 'gu'),
    (m) => `${m[1]} ${m[2]} ${num(m[3])}${m[4] ? '×' + num(m[4]) : ''} cm`);
  // "49 cm 6 kanat" / "47'lik 5 kanat"
  take(new RegExp(`${N}\\s*(?:cm|'lik|lik|luk|lük)?\\s*(\\d{1,2})\\s*(?:adet\\s*)?(kanat|cam|pencere|parça|panel)`, 'gu'), (m) => `${m[2]} ${m[3]} ${num(m[1])} cm`);
  // "en 120 boy 150", "genişlik 120 yükseklik 150"
  take(new RegExp(`(?:en|eni|genişli[kğ]\\p{L}*)\\s*:?\\s*${N}\\s*(?:cm)?\\D{0,12}?(?:boy|boyu|yüksekli[kğ]\\p{L}*)\\s*:?\\s*${N}`, 'gu'), (m) => `${num(m[1])}×${num(m[2])} cm`);
  // "120x150", "120 x 150 cm"
  take(new RegExp(`${N}\\s*(?:cm)?\\s*x\\s*${N}`, 'gu'), (m) => `${num(m[1])}×${num(m[2])} cm`);
  // "49 cm", "150 santim"
  take(new RegExp(`${N}\\s*(?:cm|santim|santimetre)(?![\\p{L}])`, 'gu'), (m) => `${num(m[1])} cm`);
  return out.slice(0, 6);
}

// ---------------------------------------------------------------- niyetler
const PRICE_ASK = /fiyat|ne\s*kadar|kaç\s*(?:para|tl|lira)|ücret|tutar|kaça|maliyet|m²\s*fiyat|metrekare/u;
const ORDER = /sipariş|satın\s*al|almak\s*ist|alaca[ğk]|alıca[mz]|alırım|ölçü(?:ye|\s*almaya)?\s*gel|keşif|montaj\s*(?:randevu|için\s*gel|ne\s*zaman)|randevu|kapıda\s*ödeme|adres(?:im|e)|kargola|gönderir\s*misiniz|nasıl\s*(?:sipariş|alabilir)/u;
const PRICE_GIVEN = /\d[\d.]*(?:,\d+)?\s*(?:tl|₺|lira)(?![\p{L}])/u;
const GREETING = /^(?:merhaba+|selam(?:lar)?|slm|mrb|iyi\s*günler|günaydın|iyi\s*akşamlar|hey|sa|selamün\s*aleyküm|as)[\s!.,?]*$/u;

export function pageKind(url: string | null | undefined): PageKind {
  const u = lower(String(url ?? ''));
  if (!u) return 'diger';
  let p = u;
  try { p = new URL(u).pathname; } catch { p = u.replace(/^[a-z]+:\/\/[^/]+/, ''); }
  if (/\/(?:urun|ürün|product|plise-perde\/)/.test(p)) return 'urun';
  if (/olcu|ölçü|olcum|ölçüm|sihirbaz|measure/.test(p)) return 'olcu';
  if (p === '' || p === '/' || /^\/(?:index\.html?|anasayfa)?\/?$/.test(p) || /^\/?[?#]/.test(p)) return 'ana';
  return 'diger';
}

function shortLine(t: string, max = 110) {
  const s = maskPersonal(t).replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

/** Kurala dayalı tek satırlık konu: niyet + ürün + yer + ölçü; hiçbiri yoksa ilk anlamlı ziyaretçi mesajı. */
export function ruleTopic(ins: Pick<Insights, 'order_intent' | 'price_asked' | 'products' | 'measures' | 'city' | 'district'>, userTexts: string[]): string {
  const first = userTexts.map((x) => x.trim()).find((x) => x && !GREETING.test(lower(x)) && !findPhone(x)) ?? userTexts.find((x) => x.trim()) ?? '';
  const parts: string[] = [];
  if (ins.order_intent) parts.push('Sipariş/ölçü istiyor');
  else if (ins.price_asked) parts.push('Fiyat sordu');
  if (ins.products.length) parts.push(ins.products.slice(0, 2).join(', '));
  if (ins.measures.length) parts.push(ins.measures.length === 1 ? ins.measures[0] : `${ins.measures.length} ölçü`);
  if (ins.city) parts.push(ins.district ? `${ins.district}/${ins.city}` : ins.city);
  if (parts.length >= 2) return parts.join(' · ');
  const line = shortLine(first);
  return parts.length ? `${parts[0]}: ${line}` : line || 'Kısa sohbet';
}

export function extractInsights(messages: ChatMsg[], pageUrl?: string | null): Insights {
  const msgs = Array.isArray(messages) ? messages : [];
  const userTexts = msgs.filter((m) => m.role === 'user').map((m) => String(m.text ?? ''));
  const botTexts = msgs.filter((m) => m.role !== 'user').map((m) => String(m.text ?? ''));
  const userAll = userTexts.join('\n');
  // Yer: önce ziyaretçinin yazdıkları (botun genel "Gaziantep içi montaj" cümlesi yer sayılmaz)
  let city: string | null = null;
  let district: string | null = null;
  for (const t of userTexts) {
    const p = detectPlace(t);
    if (p.district && !district) { district = p.district; }
    if (p.city && !city) city = p.city;
    if (city && district) break;
  }
  if (district && city && DISTRICTS[district] && DISTRICTS[district] !== city) district = null;
  let products = detectProducts(userAll);
  if (!products.length) {
    // Bot tek bir seri için fiyat söylediyse o seri konuşulmuştur
    const priced = Array.from(new Set(botTexts.filter((t) => PRICE_GIVEN.test(lower(t))).flatMap(detectProducts)));
    if (priced.length === 1) products = priced;
  }
  const measures: string[] = [];
  for (const t of userTexts) for (const m of detectMeasures(t)) if (!measures.includes(m)) measures.push(m);
  const base = {
    city, district,
    products,
    measures: measures.slice(0, 6),
    price_given: botTexts.some((t) => PRICE_GIVEN.test(lower(t))),
    price_asked: PRICE_ASK.test(lower(userAll)),
    order_intent: ORDER.test(lower(userAll)),
    has_phone: userTexts.some((t) => !!findPhone(t)),
    page_kind: pageKind(pageUrl),
    user_msgs: userTexts.length,
    ended_on_question: (() => { const last = msgs[msgs.length - 1]; return !!last && last.role !== 'user' && /\?\s*$/.test(String(last.text ?? '').trim()); })(),
  };
  return { v: INSIGHT_VERSION, ...base, topic: ruleTopic(base, userTexts) };
}

/** Sonuç: talep > telefon > devir > yanıtsız > bilgi aldı. */
export function classifyOutcome(s: { has_lead?: boolean; has_contact?: boolean; handoff?: boolean }, ins: Pick<Insights, 'has_phone' | 'user_msgs' | 'ended_on_question'>): Outcome {
  if (s.has_lead) return 'talep';
  if (s.has_contact || ins.has_phone) return 'telefon';
  if (s.handoff) return 'devir';
  // Ziyaretçi tek mesajla ayrıldıysa ya da botun son sorusuna cevap vermediyse
  if ((ins.user_msgs ?? 0) <= 1 || ins.ended_on_question) return 'yanitsiz';
  return 'bilgi';
}
