// İçerik metninde çekim senaryosu ve paylaşılacak açıklama birlikte durabilir.
// "AÇIKLAMA (paylaşılır)" işaretinden sonrası yayına giden metindir; üstteki senaryo hiçbir platforma gönderilmez.
export const CAPTION_MARK = '═══ AÇIKLAMA (paylaşılır) ═══';
export function captionOf(body: unknown): string {
  const s = String(body ?? '');
  const i = s.indexOf(CAPTION_MARK);
  return (i >= 0 ? s.slice(i + CAPTION_MARK.length) : s).trim();
}
