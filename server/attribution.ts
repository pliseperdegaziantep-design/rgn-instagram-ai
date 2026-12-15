// Ölçüm: siparişleri kaynağa (kanala) bağlar ve reklam harcamasıyla eşleştirip ROAS hesaplar.
// Kaynak önceliği: 1) elle atanan kanal  2) siparişteki reklam tıklaması / UTM  3) aynı telefonun sipariş öncesi ilk mesaj kanalı
// (WhatsApp, Instagram, Messenger, site sohbeti)  4) bilinmiyor. Pazaryeri siparişleri kendi pazaryeri kanalına yazılır.
// Kurallar: tahmin ve kesin veri ayrı gösterilir; "geniş" Meta ROAS bir VARSAYIMDIR (mesaj kanalları çoğunlukla Meta reklamından gelir).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad } from './http.js';
import { audit } from './settings.js';
import { clampDays } from './datastart.js';

export const CHANNELS = ['Meta reklam', 'Google', 'WhatsApp', 'Instagram', 'Facebook/Messenger', 'TikTok', 'Site/Plisa', 'Tavsiye', 'Mağaza/telefon', 'Trendyol', 'Hepsiburada', 'Amazon', 'Diğer', 'Bilinmiyor'] as const;
const MESSAGE_CHANNELS = ['WhatsApp', 'Instagram', 'Facebook/Messenger'];
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Son N günün site + pazaryeri siparişlerini kaynaklarıyla döndürür */
export async function attributedOrders(ws: string, days = 30) {
  const d = await clampDays(ws, Math.max(1, Math.min(366, Math.floor(days))));
  return q<any>(
    `WITH so AS (
        SELECT o.order_no, o.customer_name, o.city, o.source, o.status, coalesce(o.order_date, o.synced_at) od,
               coalesce(nullif(o.revenue,0), o.total, 0)::numeric amount, o.attribution a,
               right(regexp_replace(coalesce(o.phone,''), '\\D', '', 'g'), 10) ph
          FROM site_orders o
         WHERE o.workspace_id=$1 AND coalesce(o.order_date, o.synced_at) >= now() - ($2 || ' days')::interval AND coalesce(o.status,'') !~* '(iptal|cancel)'
      ), conv AS (
        SELECT DISTINCT ON (so.order_no) so.order_no, v.channel
          FROM so JOIN contacts c ON c.workspace_id=$1 AND length(so.ph)=10 AND right(regexp_replace(coalesce(c.phone,''), '\\D', '', 'g'), 10)=so.ph
                  JOIN conversations v ON v.workspace_id=$1 AND v.contact_id=c.id AND v.created_at <= so.od AND v.created_at >= so.od - interval '60 days'
         ORDER BY so.order_no, v.created_at ASC
      )
      SELECT 'site:' || so.order_no ref, 'site' kind, so.order_no label, so.customer_name, so.city, so.source, so.status, so.od order_date, so.amount,
             oc.channel manual_channel,
             CASE
               -- Meta reklamı yalnız reklam tıklaması (fbclid) ya da ücretli UTM varsa; organik Instagram/Facebook kaynağı reklam sayılmaz
               WHEN coalesce((so.a->>'meta_click')::boolean,false)
                 OR (lower(coalesce(so.a->>'source','')) ~ '(facebook|instagram|meta|fb|ig)' AND lower(coalesce(so.a->>'medium','')) ~ '(cpc|paid|ads|reklam|ppc)') THEN 'Meta reklam'
               WHEN lower(coalesce(so.a->>'source','')) ~ '(instagram|ig)' THEN 'Instagram'
               WHEN lower(coalesce(so.a->>'source','')) ~ '(facebook|fb|meta)' THEN 'Facebook/Messenger'
               WHEN coalesce((so.a->>'google_click')::boolean,false) OR lower(coalesce(so.a->>'source','')) ~ 'google' THEN 'Google'
               WHEN lower(coalesce(so.a->>'source','')) ~ 'tiktok' THEN 'TikTok'
             END click_channel,
             CASE conv.channel
               WHEN 'whatsapp' THEN 'WhatsApp'
               WHEN 'instagram_dm' THEN 'Instagram' WHEN 'instagram_comment' THEN 'Instagram' WHEN 'instagram' THEN 'Instagram'
               WHEN 'messenger' THEN 'Facebook/Messenger' WHEN 'facebook_comment' THEN 'Facebook/Messenger'
               WHEN 'site_chat' THEN 'Site/Plisa' WHEN 'web_form' THEN 'Site/Plisa' WHEN 'site' THEN 'Site/Plisa'
               WHEN 'tiktok' THEN 'TikTok' WHEN 'tiktok_comment' THEN 'TikTok'
             END message_channel
        FROM so LEFT JOIN conv ON conv.order_no=so.order_no
                LEFT JOIN order_channel oc ON oc.workspace_id=$1 AND oc.order_ref='site:' || so.order_no
      UNION ALL
      SELECT 'mp:' || m.id::text, 'marketplace', m.provider || ' ' || coalesce(m.order_number,''), m.customer_name, m.city, m.provider, m.status,
             coalesce(m.order_date, m.created_at), coalesce(m.total,0)::numeric, oc.channel, NULL,
             CASE m.provider WHEN 'trendyol' THEN 'Trendyol' WHEN 'hepsiburada' THEN 'Hepsiburada' WHEN 'amazon' THEN 'Amazon' ELSE 'Diğer' END
        FROM marketplace_orders m LEFT JOIN order_channel oc ON oc.workspace_id=$1 AND oc.order_ref='mp:' || m.id::text
       WHERE m.workspace_id=$1 AND coalesce(m.order_date, m.created_at) >= now() - ($2 || ' days')::interval AND coalesce(m.status,'') !~* '(cancel|iptal|return|iade|unsupplied)'
      UNION ALL
      SELECT 'crm:' || o.id::text, 'crm', 'CRM ' || coalesce(o.external_ref, left(o.id::text, 8)), c.name, NULL, o.source, NULL,
             o.ordered_at, o.amount::numeric, oc.channel, NULL, NULL
        FROM orders o LEFT JOIN contacts c ON c.id=o.contact_id
             LEFT JOIN order_channel oc ON oc.workspace_id=$1 AND oc.order_ref='crm:' || o.id::text
       WHERE o.workspace_id=$1 AND o.ordered_at >= now() - ($2 || ' days')::interval
      ORDER BY 8 DESC NULLS LAST`,
    [ws, String(d)],
  ).then((rows) =>
    rows.map((r) => {
      const channel = r.manual_channel ?? r.click_channel ?? r.message_channel ?? 'Bilinmiyor';
      const paidClick = ['Meta reklam', 'Google'].includes(r.click_channel);
      const how = r.manual_channel ? 'elle' : r.click_channel ? (paidClick ? 'reklam tıklaması/UTM' : 'site kaynağı (organik)') : r.message_channel ? (r.kind === 'marketplace' ? 'pazaryeri' : 'telefon ↔ mesaj eşleşmesi') : 'bulunamadı';
      return { ref: r.ref, kind: r.kind, label: r.label, customer_name: r.customer_name, city: r.city, source: r.source, status: r.status, order_date: r.order_date, amount: Number(r.amount), channel, how };
    }),
  );
}

/** Kanal bazında sipariş/ciro + reklam harcaması ve ROAS */
export async function measurement(ws: string, days = 30) {
  const d = await clampDays(ws, Math.max(1, Math.min(366, Math.floor(days))));
  const orders = await attributedOrders(ws, d);
  const by = new Map<string, { orders: number; revenue: number }>();
  for (const o of orders) {
    const c = by.get(o.channel) ?? { orders: 0, revenue: 0 };
    c.orders++; c.revenue += o.amount;
    by.set(o.channel, c);
  }
  const spend = await q<any>(
    `SELECT platform, sum(spend) spend, sum(clicks) clicks, sum(leads) leads, array_agg(DISTINCT currency) currencies, max(date) last_date
       FROM ad_metrics WHERE workspace_id=$1 AND date >= current_date - $2::int GROUP BY platform`,
    [ws, d],
  );
  const sp = (p: string) => Number(spend.find((s) => s.platform === p)?.spend ?? 0);
  const rev = (names: string[]) => names.reduce((a, n) => a + (by.get(n)?.revenue ?? 0), 0);
  const cnt = (names: string[]) => names.reduce((a, n) => a + (by.get(n)?.orders ?? 0), 0);
  // Kesin Meta: yalnız reklam tıklaması/UTM ile kanıtlanan siparişler (elle atananlar ayrı gösterilir)
  const strict = orders.filter((o) => o.channel === 'Meta reklam' && o.how === 'reklam tıklaması/UTM');
  const strictRev = strict.reduce((a, o) => a + o.amount, 0);
  const manualMeta = orders.filter((o) => o.channel === 'Meta reklam' && o.how === 'elle');
  const totalRevenue = orders.reduce((a, o) => a + o.amount, 0);
  const known = orders.filter((o) => o.channel !== 'Bilinmiyor').reduce((a, o) => a + o.amount, 0);
  const metaSpend = sp('meta'), googleSpend = sp('google');
  const roas = (r: number, s: number) => (s > 0 ? r2(r / s) : null);
  const cpa = (n: number, s: number) => (n > 0 && s > 0 ? r2(s / n) : null);
  return {
    period_days: d,
    totals: { orders: orders.length, revenue: r2(totalRevenue), known_revenue_pct: totalRevenue > 0 ? Math.round((known / totalRevenue) * 100) : 0, unknown_orders: orders.filter((o) => o.channel === 'Bilinmiyor').length },
    channels: [...by.entries()].map(([channel, v]) => ({ channel, orders: v.orders, revenue: r2(v.revenue) })).sort((a, b) => b.revenue - a.revenue),
    ad_spend: spend.map((s) => ({ platform: s.platform, spend: Number(s.spend ?? 0), clicks: Number(s.clicks ?? 0), leads: Number(s.leads ?? 0), currency: s.currencies?.[0] ?? 'TRY', last_date: s.last_date })),
    roas: {
      meta_strict: { value: roas(strictRev, metaSpend), revenue: r2(strictRev), orders: strict.length, spend: metaSpend, cost_per_order: cpa(strict.length, metaSpend), manual_orders: manualMeta.length, manual_revenue: r2(manualMeta.reduce((a, o) => a + o.amount, 0)), label: 'Meta (kesin): yalnız reklam tıklaması/UTM ile gelen siparişler; elle "Meta reklam" atananlar dahil değil' },
      meta_broad: { value: roas(rev(['Meta reklam', ...MESSAGE_CHANNELS]), metaSpend), revenue: r2(rev(['Meta reklam', ...MESSAGE_CHANNELS])), orders: cnt(['Meta reklam', ...MESSAGE_CHANNELS]), spend: metaSpend, cost_per_order: cpa(cnt(['Meta reklam', ...MESSAGE_CHANNELS]), metaSpend), label: 'Meta (geniş, VARSAYIM): + WhatsApp/Instagram/Messenger mesajından gelen siparişler; organik mesajlar da dahil olabilir' },
      google: { value: roas(rev(['Google']), googleSpend), revenue: r2(rev(['Google'])), orders: cnt(['Google']), spend: googleSpend, cost_per_order: cpa(cnt(['Google']), googleSpend), label: 'Google: reklam tıklaması/UTM ile gelen siparişler' },
      total: { value: roas(totalRevenue, metaSpend + googleSpend), spend: r2(metaSpend + googleSpend), label: 'Toplam ciro / toplam reklam harcaması (MER)' },
    },
    notes: [
      'Ciro sipariş panellerindeki tutardır (KDV dahil, maliyet ve iade düşülmemiş); ROAS kâr değildir.',
      'Reklam harcaması RGN AI\'ye içe aktarılan/bağlanan reklam verisinden gelir; eksikse ROAS düşük/boş görünür.',
      '"Bilinmiyor" siparişlerin kaynağını Ölçüm sekmesinden seçtikçe ölçüm netleşir.',
    ],
  };
}

export async function registerAttribution(app: FastifyInstance) {
  app.get('/api/ws/finance/measurement', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const p = z.object({ days: z.coerce.number().int().min(1).max(366).optional() }).parse(req.query);
    return measurement(ctx.workspaceId, p.days ?? 30);
  });

  app.get('/api/ws/finance/orders-attributed', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const p = z.object({ days: z.coerce.number().int().min(1).max(366).optional(), only_unknown: z.coerce.boolean().optional() }).parse(req.query);
    const rows = await attributedOrders(ctx.workspaceId, p.days ?? 30);
    return { channels: CHANNELS, orders: (p.only_unknown ? rows.filter((r) => r.channel === 'Bilinmiyor') : rows).slice(0, 300) };
  });

  app.put('/api/ws/finance/order-channel', async (req) => {
    const ctx = await wsAuth(req, 'crm.write');
    const b = z.object({ ref: z.string().regex(/^(site|mp):[\w\-]{1,80}$/), channel: z.enum(CHANNELS).nullable() }).parse(req.body);
    // Sipariş bu markaya ait mi?
    const [kind, id] = b.ref.split(':');
    const own = kind === 'site'
      ? await one('SELECT 1 FROM site_orders WHERE workspace_id=$1 AND order_no=$2', [ctx.workspaceId, id])
      : await one('SELECT 1 FROM marketplace_orders WHERE workspace_id=$1 AND id::text=$2', [ctx.workspaceId, id]);
    if (!own) throw bad('Sipariş bulunamadı.');
    if (b.channel === null || b.channel === 'Bilinmiyor') await q('DELETE FROM order_channel WHERE workspace_id=$1 AND order_ref=$2', [ctx.workspaceId, b.ref]);
    else
      await q(
        `INSERT INTO order_channel(workspace_id,order_ref,channel,updated_by,updated_at) VALUES ($1,$2,$3,$4,now())
         ON CONFLICT (workspace_id,order_ref) DO UPDATE SET channel=$3, updated_by=$4, updated_at=now()`,
        [ctx.workspaceId, b.ref, b.channel, ctx.userId],
      );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'order.channel', targetId: b.ref, meta: { channel: b.channel } });
    return { ok: true };
  });
}
