// Tek yapay zekâ kapısı: duraklatılmış ya da aylık sınırı dolmuş çalışma alanında hiçbir yol model çağıramaz
import { one } from './db.js';

export class AiBlocked extends Error {}
export async function assertAiAllowed(ws: string) {
  const w = await one<any>(`SELECT monthly_cost_limit_usd lim, monthly_token_limit tok, coalesce(ai_paused,false) paused FROM workspaces WHERE id=$1`, [ws]);
  if (!w) throw new AiBlocked('Çalışma alanı bulunamadı.');
  if (w.paused) throw new AiBlocked('Bu çalışma alanında yapay zekâ duraklatıldı.');
  const u = await one<any>(`SELECT coalesce(sum(cost_usd),0) c, coalesce(sum(input_tokens+output_tokens),0) t FROM usage_events WHERE workspace_id=$1 AND created_at >= date_trunc('month', now())`, [ws]);
  if (Number(u.c) >= Number(w.lim) || Number(u.t) >= Number(w.tok)) throw new AiBlocked('Aylık yapay zekâ sınırı doldu.');
}
