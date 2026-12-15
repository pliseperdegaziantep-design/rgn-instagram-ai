// WhatsApp "yalnız oku / öğren" kanalı için KVKK ayıklayıcısı (Plise Perde sitesindeki Plisa V2 ayıklayıcısından alındı).
// Veritabanına WhatsApp mesaj metni YALNIZ redactWaText'ten geçerek yazılır: telefon, e-posta, IBAN, kart, TC kimlik benzeri
// numaralar, adres ve ad-soyad yer tutucuyla değiştirilir. Ölçüler (110x200, 245 cm), il/ilçe adları ve kısa sayılar korunur.
/**
 * Veri minimizasyonu (KVKK taslağı Bölüm 6): model sağlayıcısına yurt dışı aktarım güvencesi kurulmadan
 * kimlik/iletişim verisi GİTMEZ. Müşteri mesajı modele gönderilmeden önce telefon, e-posta, TC kimlik no,
 * kart/IBAN, adres ve ad-soyad yer tutucuyla değiştirilir. Kimlik bilgisi yalnız talep formuyla CRM'e yazılır.
 * Ölçüler (ör. 110x200, 245 cm), fiyat soruları ve İL / İLÇE adları (kargo ve montaj için gerekli) korunur.
 *
 * Ad ayıklama kalıpları: "adım X Y", "benim adım X", "ismim X", "isim: X Y", "ad soyad: X Y", "ben X Y"
 * (büyük harfle başlayan 2-3 kelime) ve telefon / il-ilçe yanında duran Büyük Harfli Ad Soyad.
 * Yanlış pozitif sınırı: "ben" ve bitişiklik kalıpları en az 2 büyük harfli kelime ister; seri/ürün ve adres
 * sözcükleri (Nova, Nano Pro, Plise, Mahallesi, Caddesi…) ad sayılmaz.
 */
import crypto from 'node:crypto';

export type RedactionKind = "telefon" | "eposta" | "kimlik_no" | "kart" | "iban" | "adres" | "ad";

// ---------------------------------------------------------------- korunan yer adları (il + Gaziantep ilçeleri)
const PROVINCES = ["Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Aksaray", "Amasya", "Ankara", "Antalya", "Ardahan", "Artvin", "Aydın", "Balıkesir", "Bartın", "Batman", "Bayburt", "Bilecik", "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa", "Çanakkale", "Çankırı", "Çorum", "Denizli", "Diyarbakır", "Düzce", "Edirne", "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Gaziantep", "Giresun", "Gümüşhane", "Hakkari", "Hatay", "Iğdır", "Isparta", "İstanbul", "İzmir", "Kahramanmaraş", "Karabük", "Karaman", "Kars", "Kastamonu", "Kayseri", "Kilis", "Kırıkkale", "Kırklareli", "Kırşehir", "Kocaeli", "Konya", "Kütahya", "Malatya", "Manisa", "Mardin", "Mersin", "Muğla", "Muş", "Nevşehir", "Niğde", "Ordu", "Osmaniye", "Rize", "Sakarya", "Samsun", "Siirt", "Sinop", "Sivas", "Şanlıurfa", "Şırnak", "Tekirdağ", "Tokat", "Trabzon", "Tunceli", "Uşak", "Van", "Yalova", "Yozgat", "Zonguldak"];
const DISTRICTS = ["Şahinbey", "Şehitkamil", "Oğuzeli", "Nizip", "İslahiye", "Nurdağı", "Araban", "Karkamış", "Yavuzeli"];
const GEO_NAMES = [...DISTRICTS, ...PROVINCES];

const LOOSE: Record<string, string> = { ş: "[şs]", s: "[şs]", ı: "[ıiI]", i: "[ıiİI]", ğ: "[ğg]", g: "[ğg]", ü: "[üu]", u: "[üu]", ö: "[öo]", o: "[öo]", ç: "[çc]", c: "[çc]" };
function looseSource(name: string): string {
  return [...name.toLocaleLowerCase("tr")].map((ch) => LOOSE[ch] ?? ch).join("");
}
// Yalnız başı sınırlı (ek alabilir: "Şahinbey'de"); ASCII yazım ve küçük harf de korunur.
const GEO_RE = new RegExp(`(?<![\\p{L}\\d])(?:${GEO_NAMES.filter((n) => n.length > 5).map(looseSource).join("|")}|(?:${GEO_NAMES.filter((n) => n.length <= 5).map(looseSource).join("|")})(?![\\p{L}]))`, "giu");

const SENT_OPEN = "\uE000";
const SENT_CLOSE = "\uE001";
const SENT_RE = /\uE000(.)\uE001/g;

// ---------------------------------------------------------------- ad yardımcıları
const NOT_NAME = new Set(["nova", "premium", "neo", "fashion", "nano", "clean", "insulation", "pro", "plus", "slim", "honeycomp", "karartma", "plise", "perde", "plisa", "cam", "balkon", "pimapen", "kapı", "pencere", "sabit", "mah", "mahalle", "mahallesi", "cad", "cadde", "caddesi", "cd", "sok", "sokak", "sokağı", "sk", "bulvar", "bulvarı", "blv", "apt", "apartman", "apartmanı", "sitesi", "site", "blok", "kat", "daire", "no", "merhaba", "selam", "teşekkürler", "tamam", "evet", "hayır", "ölçü", "montaj", "kargo", "fiyat", "sipariş", "whatsapp", "türkiye"]);
const CAP_WORD = /^\p{Lu}[\p{Ll}'’]+$/u;
function isNameWord(w: string): boolean {
  return CAP_WORD.test(w) && !NOT_NAME.has(w.toLocaleLowerCase("tr").replace(/['’].*$/, ""));
}

// ---------------------------------------------------------------- adres kalıbı
const KW_PLAIN = String.raw`(?:mah(?:alle(?:si)?)?\.?|sok(?:ak|ağı)?\.?|sk\.|cad(?:de(?:si)?)?\.?|cd\.|bulvar[ıi]?|blv\.?|apt\.?|apartman[ıi]?)(?![\p{L}])`;
const KW_NUM = String.raw`(?:(?:no|daire|kat)\s*[:.]?\s*\d+[a-z]?(?![\p{L}\d])|blok\s*[:.]?\s*(?:\d+|[a-z])(?![\p{L}\d]))`;
// Anahtar sözcükten sonra gelen "No:12 D:3", "12", "5/A" belirteçleri; ölçü (110x200, 245 cm, 3 adet) tüketilmez.
const POST = String.raw`(?:\s*(?:${KW_NUM}|d\s*[:.]\s*\d+[a-z]?(?![\p{L}\d]))|\s+\d{1,4}(?!\d)(?:[/-]\d{1,4})?\.?(?!\s*(?:[x×*]|cm\b|mm\b|m\b|m2\b|adet\b|tane\b))){0,4}`;
const PRE = String.raw`(?:(?:[\p{L}'’]+|\d{1,4}\.)\s+){0,2}`;
const ADDRESS_A = new RegExp(`(?<![\\p{L}\\d])${PRE}${KW_PLAIN}${POST}`, "giu");
const ADDRESS_B = new RegExp(`(?<![\\p{L}\\d])${KW_NUM}${POST}`, "giu");
const ADDRESS_SITE = new RegExp(`(?<![\\p{L}\\d])[\\p{L}'’]+\\s+sitesi(?![\\p{L}])${POST}`, "giu");

// ---------------------------------------------------------------- ad kalıpları
// Anahtar sözcük (büyük/küçük harf fark etmez) + arkasından en çok 3 kelime; yalnız ardışık BÜYÜK harfli kelimeler ad sayılır.
const NAME_LABEL = /(?<![\p{L}])(?:benim\s+)?(?:ad[ıiİI]m(?:\s+soyad[ıiİI]m)?|[iİ]smim|[iİ]sim\s*soyisim|ad\s*soyad|ad[ıiİI]\s+soyad[ıiİI])\s*[:\-–]?\s*((?:[\p{L}'’]+)(?:\s+[\p{L}'’]+){0,2})/giu;
const NAME_LABEL_COLON = /(?<![\p{L}])(?:[iİ]sim|ad|soyad)\s*:\s*((?:[\p{L}'’]+)(?:\s+[\p{L}'’]+){0,2})/giu;
const NAME_BEN = /(?<![\p{L}])ben\s+((?:[\p{L}'’]+)(?:\s+[\p{L}'’]+){1,2})/giu;
// Telefon / il-ilçe yanındaki Büyük Harfli Ad Soyad (2-3 kelime)
const NAME_RUN = /(?<![\p{L}])(\p{Lu}[\p{Ll}'’]+(?:\s+\p{Lu}[\p{Ll}'’]+){1,2})(?![\p{L}])/gu;

function takeNameWords(words: string, min: number): { name: string; rest: string } | null {
  const parts = words.split(/(\s+)/);
  let count = 0; let end = 0;
  for (let i = 0; i < parts.length; i += 2) {
    if (!isNameWord(parts[i])) break;
    count++; end = i + 1;
  }
  if (count < min) return null;
  return { name: parts.slice(0, end).join(""), rest: parts.slice(end).join("") };
}

export function redactPersonalData(input: string): { text: string; found: RedactionKind[] } {
  const originals: string[] = [];
  let text = String(input ?? "").replace(/[\uE000\uE001]/g, " ");
  const found = new Set<RedactionKind>();
  const rep = (kind: RedactionKind, re: RegExp, replacement = `[${kind}]`) => {
    text = text.replace(re, () => { found.add(kind); return replacement; });
  };

  rep("eposta", /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu);
  rep("iban", /\bTR\s?\d{2}(?:[\s-]?\d{4}){5}[\s-]?\d{2}\b/gi);
  // TR cep / sabit / uluslararası telefon (boşluk, tire, parantezli yazımlar dahil)
  rep("telefon", /(?:\+|00)\d{1,3}[\s-]?\(?\d{2,4}\)?(?:[\s-]?\d{2,4}){2,4}|(?:\b0|\b90|\+90)?[\s-]?\(?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b|\b0\s?\(?[2-4]\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g);
  rep("kart", /\b\d(?:[ -]?\d){12,18}\b/g);
  rep("kimlik_no", /\b[1-9]\d{10}\b/g);

  // İl / ilçe adlarını koru: yer tutucu sözcüklerle değiştir, en sonda geri koy (adres/ad kuralları yutamaz).
  text = text.replace(GEO_RE, (m) => { originals.push(m); return `${SENT_OPEN}${String.fromCharCode(0xe100 + originals.length - 1)}${SENT_CLOSE}`; });

  for (const re of [ADDRESS_A, ADDRESS_SITE, ADDRESS_B]) rep("adres", re);

  const named = (re: RegExp, min: number) => {
    text = text.replace(re, (m, words: string) => {
      const t = takeNameWords(words, min);
      if (!t) return m;
      found.add("ad");
      return t.rest ? `[ad] ${t.rest.trimStart()}` : "[ad]";
    });
  };
  named(NAME_LABEL, 1);
  named(NAME_LABEL_COLON, 1);
  named(NAME_BEN, 2);
  // Telefon veya il/ilçe yanında (hemen önce ya da sonra, en çok virgül/tire ile ayrılmış) duran Ad Soyad
  text = text.replace(NAME_RUN, (m, run: string, offset: number, whole: string) => {
    const t = takeNameWords(run, 2);
    if (!t || t.rest) return m;
    const before = whole.slice(Math.max(0, offset - 14), offset);
    const after = whole.slice(offset + m.length, offset + m.length + 14);
    const near = /(?:\[telefon\]|\uE000.\uE001)[\s,;:–-]*$/u.test(before) || /^[\s,;:–-]*(?:\[telefon\]|\uE000.\uE001)/u.test(after);
    if (!near) return m;
    found.add("ad");
    return "[ad]";
  });

  text = text.replace(SENT_RE, (_m, ch: string) => originals[ch.charCodeAt(0) - 0xe100] ?? "");
  return { text, found: [...found] };
}


/**
 * WhatsApp mesaj metni ayıklama (KVKK, en iyi çaba). Veritabanına YALNIZ bu fonksiyondan geçmiş metin yazılır.
 * Önce Plisa'nın site ayıklayıcısı (telefon, e-posta, TR IBAN, kart, TC kimlik, adres, ad), ardından WhatsApp'a özgü ek
 * savunmalar: yabancı IBAN, 10+ haneli her rakam dizisi (nokta/tire ile bölünmüş olsa da; boşluklu yazım ölçü listeleriyle karışmasın diye yalnız telefon kalıbıyla), wa.me bağlantıları.
 * Ölçüler (110x200, 245 cm), il/ilçe adları ve kısa sayılar korunur.
 */
export type WaRedaction = RedactionKind | "numara" | "baglanti";
export const WA_BODY_MAX = 4000;

export function redactWaText(input: string): { text: string; found: WaRedaction[] } {
  const found = new Set<WaRedaction>();
  let text = String(input ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  // wa.me / api.whatsapp.com bağlantıları numara taşır.
  text = text.replace(/(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com)\/[^\s]*/gi, () => { found.add("baglanti"); return "[baglanti]"; });
  // Yabancı IBAN (TR dışı da): 2 harf + 2 rakam + 10-30 harf/rakam (boşluklu yazım dahil).
  text = text.replace(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{2,4}){3,8}\b/g, (m) => {
    if (!/\d{6}/.test(m.replace(/[ -]/g, ""))) return m;
    found.add("iban"); return "[iban]";
  });
  const base = redactPersonalData(text);
  base.found.forEach((k) => found.add(k));
  text = base.text;
  // Kalan uzun rakam dizileri (TC kimlik benzeri, müşteri/sipariş/kargo takip, bölünmüş telefon): 10+ rakam.
  text = text.replace(/(?<![\p{L}\d])\d(?:[.\-]?\d){9,}(?![\p{L}\d])/gu, () => { found.add("numara"); return "[numara]"; });
  text = text.replace(/[ \t]{2,}/g, " ").trim().slice(0, WA_BODY_MAX);
  return { text, found: [...found] };
}

// ---------------------------------------------------------------- takma ad (KVKK: ham numara saklanmaz)
function hashKey() {
  const base = process.env.WA_HASH_SECRET || (process.env.APP_ENCRYPTION_KEY ? 'enc:' + process.env.APP_ENCRYPTION_KEY : '');
  if (!base) {
    if (process.env.NODE_ENV === 'production') throw new Error('WA_HASH_SECRET veya APP_ENCRYPTION_KEY tanımlı değil');
    return crypto.createHash('sha256').update('rgn-dev-only-wa:' + (process.env.DATABASE_URL ?? '')).digest();
  }
  return crypto.createHash('sha256').update('rgn-wa-hash-v1:' + base).digest();
}
/** Müşterinin WhatsApp kimliğinden (wa_id / telefon) anahtarlı özet: aynı kişi hep aynı özete gider, özetten numara geri çıkarılamaz. */
export function waHash(waId: string): string {
  const digits = String(waId ?? '').replace(/\D/g, '');
  return crypto.createHmac('sha256', hashKey()).update(digits).digest('hex');
}
