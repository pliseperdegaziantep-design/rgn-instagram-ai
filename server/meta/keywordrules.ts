// Yorum anahtar kelime kuralları (saf mantık; veritabanı ve ağ erişimi yok, testte doğrudan kullanılır).
// Bu yorumlar otomatik yanıtlanmaz; taslak insan onayına kalır.
export const RISKY_COMMENT = /şikayet|şikâyet|iade|bozuk|kırık|kırıl|hasar|yırt|kötü|rezalet|berbat|dolandır|sahtekar|mağdur|param|parayı|geri öde|avukat|tüketici hakem|gelmedi|geç geldi|yanlış geldi|eksik geldi|memnun değil|ilgilenmiyor|cevap vermiyor|ulaşamıyorum|aldatıl|kandır/i;

export type KeywordRule = { key: string; username: string; words: string[]; maxWords: number; dm: string; replyDmSent: string; replyFallback: string };
export const KEYWORD_RULES: KeywordRule[] = [
  {
    key: 'olcu',
    username: 'pliseperde.gaziantep',
    words: ['olcu', 'olcuu'],
    maxWords: 4,
    dm: 'Merhaba 👋 Ölçü Asistanı linkiniz: https://pliseperdegaziantep.com/olcu-rehberi.html\n\nCam balkon ya da pencerenizi seçin; kanat kanat metreyi nereye tutacağınızı gösteriyor, sonunda ölçüleriniz yazılı olarak hazır oluyor. Takıldığınız yer olursa buradan yazabilirsiniz.',
    replyDmSent: 'Linki DM\'den gönderdik 🙌 Mesaj isteklerinize de bakmayı unutmayın.',
    replyFallback: 'Ölçü Asistanı: pliseperdegaziantep.com/olcu-rehberi.html 🙌 Profilimizdeki linkten de açabilirsiniz.',
  },
];
export const KEYWORD_HOURLY_CAP = 60;
const foldTr = (t: string) => t.toLocaleLowerCase('tr').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ı/g, 'i');
/** Yorum bir anahtar kelime kuralına uyuyorsa kuralı döndürür. Uzun yorumlar ve şikâyet olabilecekler normal akışa kalır. */
export function matchKeywordRule(username: string | null | undefined, text: string): KeywordRule | null {
  // Rakam içeren yorum (ölçü/adet yazmış) fiyat sorusudur: normal yanıt akışına kalır
  if (!username || !text || RISKY_COMMENT.test(text) || /\d/.test(text)) return null;
  const words = foldTr(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return null;
  for (const r of KEYWORD_RULES) {
    if (r.username !== String(username).toLowerCase()) continue;
    if (words.length <= r.maxWords && words.some((w) => r.words.map(foldTr).includes(w))) return r;
  }
  return null;
}

