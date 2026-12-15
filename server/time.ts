/** Belirli bir saat dilimindeki yerel tarih-saati ("2026-12-01T10:00") UTC ISO'ya çevirir. */
export function zonedToUtc(local: string, tz: string): string {
  const asUtc = new Date(local.length === 16 ? local + ':00Z' : local + 'Z');
  if (isNaN(asUtc.getTime())) throw new Error('Geçersiz tarih');
  const offset = tzOffsetMs(asUtc, tz);
  const guess = new Date(asUtc.getTime() - offset);
  // DST sınırında ikinci düzeltme
  const offset2 = tzOffsetMs(guess, tz);
  return new Date(asUtc.getTime() - offset2).toISOString();
}
export function tzOffsetMs(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(d.getTime() / 1000) * 1000;
}
export function formatInTz(iso: string, tz: string) {
  return new Intl.DateTimeFormat('tr-TR', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}
