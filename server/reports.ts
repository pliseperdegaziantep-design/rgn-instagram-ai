// Raporlar: yalnızca kayıtlı veriden. Eksik veri sıfır gibi gösterilmez; null + açıklama döner.
import { measurement } from './attribution.js';
import { q, one } from './db.js';

export async function computeReport(ws: string, days = 30) {
  const since = `now() - interval '${Math.max(1, Math.min(365, Math.floor(days)))} days'`;
  const gaps: string[] = [];

  const content = await q<any>(`SELECT status, count(*)::int n FROM content_items WHERE workspace_id=$1 AND created_at >= ${since} GROUP BY status`, [ws]);
  const ai = await one<any>(
    `SELECT count(*)::int tasks, count(*) FILTER (WHERE status='succeeded')::int succeeded, count(*) FILTER (WHERE status IN ('failed','blocked'))::int failed,
            coalesce(sum(input_tokens+output_tokens),0) tokens, coalesce(sum(cost_usd),0) cost_usd
       FROM tasks WHERE workspace_id=$1 AND created_at >= ${since}`,
    [ws],
  );
  const pipeline = await q<any>(
    `SELECT p.name pipeline, s.name stage, s.kind, s.position, count(d.id)::int deals, sum(d.estimated_value) estimated
       FROM deal_stages s JOIN pipelines p ON p.id=s.pipeline_id LEFT JOIN deals d ON d.stage_id=s.id
      WHERE s.workspace_id=$1 GROUP BY p.name, p.created_at, s.name, s.kind, s.position ORDER BY p.created_at, s.position`,
    [ws],
  );
  const lostReasons = await q<any>(
    `SELECT coalesce(lost_reason,'(belirtilmemiş)') reason, count(*)::int n FROM deals d JOIN deal_stages s ON s.id=d.stage_id WHERE d.workspace_id=$1 AND s.kind='lost' AND d.closed_at >= ${since} GROUP BY 1 ORDER BY 2 DESC`,
    [ws],
  );
  // Gelir kaynakları AYRI: CRM'de kazanılan fırsat (doğrulanan) / manuel sipariş / reklam platformu dönüşümü
  const crmWon = await one<any>(
    `SELECT count(*)::int n, sum(actual_value) total, count(*) FILTER (WHERE actual_value IS NULL)::int missing_value FROM deals d JOIN deal_stages s ON s.id=d.stage_id
      WHERE d.workspace_id=$1 AND s.kind='won' AND d.closed_at >= ${since}`,
    [ws],
  );
  const manualOrders = await one<any>(`SELECT count(*)::int n, sum(amount) total FROM orders WHERE workspace_id=$1 AND source='manual' AND ordered_at >= ${since}`, [ws]);
  const ads = await one<any>(
    `SELECT count(*)::int rows, sum(spend) spend, sum(impressions) impressions, sum(clicks) clicks, sum(leads) leads, sum(platform_conversions) platform_conversions,
            array_agg(DISTINCT currency) currencies, array_agg(DISTINCT source) sources, max(imported_at) last_update
       FROM ad_metrics WHERE workspace_id=$1 AND date >= (${since})::date`,
    [ws],
  );
  if (!ads.rows) gaps.push('Reklam verisi yok: reklam hesabı bağlı değil ve CSV içe aktarılmamış. Harcama ve ROAS hesaplanamaz.');
  if (!pipeline.length) gaps.push('Satış hattı tanımlanmamış.');
  if (crmWon.missing_value) gaps.push(`${crmWon.missing_value} kazanılan fırsatta gerçekleşen tutar girilmemiş; gelire dahil edilmedi.`);

  // Kampanya bazında atıf: UTM kampanya adı ↔ reklam kampanya adı (son temas, yalnızca CRM'de kazanılmış fırsatlar)
  let roas: any = { value: null, reason: '' };
  const attributed = await q<any>(
    `SELECT d.utm->>'utm_campaign' campaign, sum(d.actual_value) revenue, count(*)::int deals FROM deals d JOIN deal_stages s ON s.id=d.stage_id
      WHERE d.workspace_id=$1 AND s.kind='won' AND d.actual_value IS NOT NULL AND d.closed_at >= ${since} AND d.utm ? 'utm_campaign' GROUP BY 1`,
    [ws],
  );
  if (!ads.rows) roas.reason = 'Harcama verisi yok.';
  else if ((ads.currencies ?? []).length > 1) roas.reason = 'Birden fazla para birimi var; dönüştürme kuralı tanımlanmadan ROAS hesaplanmaz.';
  else if (!attributed.length) roas.reason = 'UTM ile reklama bağlanan, tutarı girilmiş kazanılmış fırsat yok. Gelir verisi olmadan ROAS hesaplanmaz.';
  else {
    const rev = attributed.reduce((s: number, a: any) => s + Number(a.revenue), 0);
    roas = { value: Number(ads.spend) > 0 ? +(rev / Number(ads.spend)).toFixed(2) : null, revenue: rev, spend: Number(ads.spend), method: 'Son temas: fırsat UTM kampanyası = reklam kampanya adı; yalnızca CRM\'de kazanılmış ve tutarı girilmiş fırsatlar', estimated: false, reason: '' };
  }
  const inbox = await one<any>(
    `SELECT count(*)::int conversations, count(*) FILTER (WHERE status<>'closed')::int open,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch from first_response_at - created_at)/60) FILTER (WHERE first_response_at IS NOT NULL) median_first_response_min
       FROM conversations WHERE workspace_id=$1 AND created_at >= ${since}`,
    [ws],
  );
  // Gerçek satış kanalları: web sitesi sipariş paneli ve pazaryeri siparişleri (iptal/iadeler hariç)
  const siteSales = await one<any>(
    `SELECT count(*)::int n, sum(coalesce(nullif(revenue,0),total)) total, count(*) FILTER (WHERE paid)::int paid FROM site_orders
      WHERE workspace_id=$1 AND coalesce(order_date, synced_at) >= ${since} AND coalesce(status,'') !~* '(iptal|cancel)'`,
    [ws],
  ).catch(() => null);
  const mpSales = await q<any>(
    `SELECT provider, count(*)::int n, sum(total) total FROM marketplace_orders
      WHERE workspace_id=$1 AND coalesce(order_date, created_at) >= ${since} AND coalesce(status,'') !~* '(cancel|iptal|return|iade|unsupplied)' GROUP BY provider`,
    [ws],
  ).catch(() => []);
  if (!siteSales?.n && !(mpSales ?? []).length && !crmWon.n && !manualOrders.n) gaps.push('Bu dönemde hiçbir kanalda (site, pazaryeri, CRM, manuel) satış kaydı yok; satış verisi bağlı mı kontrol edin.');
  const leadsBySource = await q<any>(`SELECT coalesce(source,'(bilinmiyor)') source, count(*)::int n FROM contacts WHERE workspace_id=$1 AND created_at >= ${since} GROUP BY 1 ORDER BY 2 DESC`, [ws]);
  const meas = await measurement(ws, days).catch(() => null);
  return {
    period_days: days,
    generated_at: new Date().toISOString(),
    content,
    ai,
    pipeline,
    lost_reasons: lostReasons,
    revenue: {
      crm_won: { deals: crmWon.n, total: crmWon.total == null ? null : Number(crmWon.total), label: "CRM'de doğrulanan (kazanılan fırsat tutarı)" },
      manual_orders: { orders: manualOrders.n, total: manualOrders.total == null ? null : Number(manualOrders.total), label: 'Manuel girilen satışlar' },
      site_orders: { orders: siteSales?.n ?? 0, total: siteSales?.total == null ? null : Number(siteSales.total), paid: siteSales?.paid ?? 0, label: 'Web sitesi sipariş paneli (iptaller hariç)' },
      marketplace_orders: { by_provider: (mpSales ?? []).map((m: any) => ({ provider: m.provider, orders: m.n, total: m.total == null ? null : Number(m.total) })), label: 'Pazaryeri siparişleri (iptal/iade hariç)' },
      platform_conversions: { value: ads.rows ? Number(ads.platform_conversions ?? 0) : null, label: 'Reklam platformunun bildirdiği dönüşümler (satış olarak sayılmaz)' },
    },
    ads: ads.rows ? { spend: Number(ads.spend ?? 0), impressions: Number(ads.impressions ?? 0), clicks: Number(ads.clicks ?? 0), leads: Number(ads.leads ?? 0), currency: ads.currencies?.[0], sources: ads.sources, last_update: ads.last_update } : null,
    roas,
    measurement_by_channel: meas ? { totals: meas.totals, channels: meas.channels, ad_spend: meas.ad_spend, roas: meas.roas } : null,
    attributed_campaigns: attributed,
    inbox,
    leads_by_source: leadsBySource,
    gaps,
  };
}
