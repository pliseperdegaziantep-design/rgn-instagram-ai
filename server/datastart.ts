// Temiz başlangıç tarihi: raporlar, ROAS ve Karne bu tarihten önceki satış ve videoları saymaz (hiçbir kayıt silinmez)
import { one } from './db.js';

export async function dataStart(ws: string): Promise<Date | null> {
  const w = await one<any>(`SELECT data_start FROM workspaces WHERE id=$1`, [ws]).catch(() => null);
  return w?.data_start ? new Date(w.data_start) : null;
}
/** İstenen gün sayısını, başlangıç tarihinden bugüne kadar olan gün sayısıyla sınırlar */
export async function clampDays(ws: string, days: number): Promise<number> {
  const s = await dataStart(ws);
  if (!s) return days;
  const n = Math.floor((Date.now() - s.getTime()) / 864e5) + 1;
  return Math.max(1, Math.min(days, n));
}
