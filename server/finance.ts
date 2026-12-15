// Mali işler: satış özeti (site + pazaryeri + fatura), fatura TASLAKLARI ve satıcı bilgileri.
// ÖNEMLİ: Bu modül resmi e-Arşiv/e-Fatura KESMEZ. Taslak hazırlar; resmi fatura GİB e-Arşiv portalı veya
// özel entegratörde kesilir, ardından kullanıcı fatura numarasını girerek taslağı "kesildi" olarak işaretler.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, notFound, idParam } from './http.js';
import { audit } from './settings.js';
import { clampDays } from './datastart.js';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const LineSchema = z.object({
  description: z.string().trim().min(1).max(300),
  qty: z.number().positive().max(100000),
  unit_price: z.number().min(0).max(100000000),
  vat_rate: z.number().min(0).max(100),
});
type Line = z.infer<typeof LineSchema>;

/** Satırları hesaplar. Fiyatlar KDV dahil ise birim fiyattan KDV ayrıştırılır. */
export function computeLines(lines: Line[], pricesIncludeVat: boolean) {
  let subtotal = 0, vat = 0, total = 0;
  const out = lines.map((l) => {
    const gross = l.unit_price * l.qty;
    const rate = l.vat_rate / 100;
    const net = pricesIncludeVat ? gross / (1 + rate) : gross;
    const lineVat = net * rate;
    const lineTotal = net + lineVat;
    subtotal += net; vat += lineVat; total += lineTotal;
    return { ...l, net: r2(net), vat: r2(lineVat), total: r2(lineTotal) };
  });
  return { lines: out, subtotal: r2(subtotal), vat_total: r2(vat), total: r2(total) };
}

export async function getInvoiceSettings(ws: string) {
  return (await one<any>('SELECT * FROM invoice_settings WHERE workspace_id=$1', [ws])) ?? { workspace_id: ws, prices_include_vat: true, default_vat_rate: null };
}

/** Mali özet: son N gün satış (kanal bazında), faturalanmamış sipariş sayısı, kesilen faturalar ve KDV toplamı */
export async function financeSummary(ws: string, days = 30) {
  const asked = days;
  days = await clampDays(ws, days); // temiz başlangıç tarihinden öncesi sayılmaz
  const clamped = days < asked;
  const since = `now() - interval '${Math.max(1, Math.min(366, Math.floor(days)))} days'`;
  const site = await one<any>(
    `SELECT count(*)::int n, coalesce(sum(coalesce(nullif(revenue,0),total)),0) total, count(*) FILTER (WHERE paid)::int paid FROM site_orders
      WHERE workspace_id=$1 AND coalesce(order_date, synced_at) >= ${since} AND coalesce(status,'') !~* '(iptal|cancel)'`,
    [ws],
  );
  const mp = await q<any>(
    `SELECT provider, count(*)::int n, coalesce(sum(total),0) total FROM marketplace_orders
      WHERE workspace_id=$1 AND coalesce(order_date, created_at) >= ${since} AND coalesce(status,'') !~* '(cancel|iptal|return|iade|unsupplied)' GROUP BY provider ORDER BY 3 DESC`,
    [ws],
  );
  const inv = await one<any>(
    `SELECT count(*) FILTER (WHERE status='issued')::int issued, count(*) FILTER (WHERE status='draft')::int drafts,
            coalesce(sum(total) FILTER (WHERE status='issued'),0) issued_total, coalesce(sum(vat_total) FILTER (WHERE status='issued'),0) issued_vat
       FROM invoices WHERE workspace_id=$1 AND created_at >= ${since}`,
    [ws],
  );
  const uninvoicedSite = await one<any>(
    `SELECT count(*)::int n, coalesce(sum(coalesce(nullif(o.revenue,0),o.total)),0) total FROM site_orders o
      WHERE o.workspace_id=$1 AND coalesce(o.order_date,o.synced_at) >= ${since} AND coalesce(o.status,'') !~* '(iptal|cancel)'
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.workspace_id=o.workspace_id AND i.source_type='site' AND i.source_id=o.order_no AND i.status<>'cancelled')`,
    [ws],
  );
  const uninvoicedMp = await one<any>(
    `SELECT count(*)::int n, coalesce(sum(o.total),0) total FROM marketplace_orders o
      WHERE o.workspace_id=$1 AND coalesce(o.order_date,o.created_at) >= ${since} AND coalesce(o.status,'') !~* '(cancel|iptal|return|iade|unsupplied)'
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.workspace_id=o.workspace_id AND i.source_type='marketplace' AND i.source_id=o.id::text AND i.status<>'cancelled')`,
    [ws],
  );
  const monthly = await q<any>(
    `SELECT to_char(m, 'YYYY-MM') AS month, sum(t)::numeric(14,2) AS total FROM (
        SELECT date_trunc('month', coalesce(order_date, synced_at)) m, coalesce(nullif(revenue,0),total) t FROM site_orders WHERE workspace_id=$1 AND coalesce(status,'') !~* '(iptal|cancel)'
        UNION ALL
        SELECT date_trunc('month', coalesce(order_date, created_at)) m, total t FROM marketplace_orders WHERE workspace_id=$1 AND coalesce(status,'') !~* '(cancel|iptal|return|iade|unsupplied)'
      ) x WHERE m >= date_trunc('month', now()) - interval '5 months' GROUP BY 1 ORDER BY 1`,
    [ws],
  );
  // Önceki dönem (aynı uzunlukta), iptal/iade sayıları ve site siparişlerinde kaynak (UTM/nereden geldi) kırılımı
  const prevWin = `coalesce(order_date, %D) >= now() - interval '${2 * Math.max(1, Math.min(366, Math.floor(days)))} days' AND coalesce(order_date, %D) < ${since} AND ${clamped ? 'false' : 'true'}`; // temiz başlangıçtan önceki dönem karşılaştırmaya girmez
  const prevSite = await one<any>(
    `SELECT count(*)::int n, coalesce(sum(coalesce(nullif(revenue,0),total)),0) total FROM site_orders WHERE workspace_id=$1 AND ${prevWin.replaceAll('%D', 'synced_at')} AND coalesce(status,'') !~* '(iptal|cancel)'`,
    [ws],
  );
  const prevMp = await q<any>(
    `SELECT provider, count(*)::int n, coalesce(sum(total),0) total FROM marketplace_orders WHERE workspace_id=$1 AND ${prevWin.replaceAll('%D', 'created_at')} AND coalesce(status,'') !~* '(cancel|iptal|return|iade|unsupplied)' GROUP BY provider`,
    [ws],
  );
  const siteCancel = await one<any>(
    `SELECT count(*)::int n, coalesce(sum(coalesce(nullif(revenue,0),total)),0) total FROM site_orders WHERE workspace_id=$1 AND coalesce(order_date, synced_at) >= ${since} AND coalesce(status,'') ~* '(iptal|cancel|iade)'`,
    [ws],
  );
  const mpCancel = await q<any>(
    `SELECT provider, count(*)::int n, coalesce(sum(total),0) total FROM marketplace_orders WHERE workspace_id=$1 AND coalesce(order_date, created_at) >= ${since} AND coalesce(status,'') ~* '(cancel|iptal|return|iade|unsupplied)' GROUP BY provider`,
    [ws],
  );
  const attribution = await q<any>(
    `SELECT coalesce(nullif(attribution->>'source',''), CASE WHEN (attribution->>'google_click')::boolean THEN 'google (tıklama)' WHEN (attribution->>'meta_click')::boolean THEN 'meta (tıklama)' END, nullif(source,''), '(bilinmiyor)') src,
            count(*)::int n, coalesce(sum(coalesce(nullif(revenue,0),total)),0) total
       FROM site_orders WHERE workspace_id=$1 AND coalesce(order_date, synced_at) >= ${since} AND coalesce(status,'') !~* '(iptal|cancel)' GROUP BY 1 ORDER BY 3 DESC LIMIT 12`,
    [ws],
  );
  const salesTotal = Number(site.total) + mp.reduce((s, m) => s + Number(m.total), 0);
  return {
    period_days: days, clean_start: clamped,
    sales: {
      total: r2(salesTotal),
      site: { orders: site.n, total: Number(site.total), paid: site.paid },
      marketplaces: mp.map((m) => ({ provider: m.provider, orders: m.n, total: Number(m.total) })),
    },
    invoices: { issued: inv.issued, drafts: inv.drafts, issued_total: Number(inv.issued_total), issued_vat: Number(inv.issued_vat) },
    uninvoiced: { site: { orders: uninvoicedSite.n, total: Number(uninvoicedSite.total) }, marketplace: { orders: uninvoicedMp.n, total: Number(uninvoicedMp.total) } },
    monthly: monthly.map((m) => ({ month: m.month, total: Number(m.total) })),
    previous_period: {
      label: `Önceki ${days} gün`,
      site: { orders: prevSite.n, total: Number(prevSite.total) },
      marketplaces: prevMp.map((m) => ({ provider: m.provider, orders: m.n, total: Number(m.total) })),
      total: r2(Number(prevSite.total) + prevMp.reduce((a, m) => a + Number(m.total), 0)),
    },
    cancellations: { site: { orders: siteCancel.n, total: Number(siteCancel.total) }, marketplaces: mpCancel.map((m) => ({ provider: m.provider, orders: m.n, total: Number(m.total) })) },
    site_by_source: attribution.map((a) => ({ source: a.src, orders: a.n, total: Number(a.total) })),
    notes: [
      'Satış tutarları sipariş panellerinden alınır (KDV dahil kabul edilir); muhasebe kaydı değildir.',
      'Pazaryeri komisyon, kargo ve iade kesintileri bu toplamda düşülmemiştir.',
      'Resmi beyan ve vergi hesabı için mali müşavirinizin kayıtları esastır.',
    ],
  };
}

const InvoiceBody = z.object({
  buyer_name: z.string().trim().min(2).max(200),
  buyer_id_no: z.string().trim().max(20).optional().nullable(),
  buyer_tax_office: z.string().trim().max(120).optional().nullable(),
  buyer_address: z.string().trim().max(500).optional().nullable(),
  buyer_email: z.string().trim().max(200).optional().nullable(),
  buyer_phone: z.string().trim().max(40).optional().nullable(),
  lines: z.array(LineSchema).min(1).max(100),
  note: z.string().trim().max(1000).optional().nullable(),
});

export async function registerFinance(app: FastifyInstance) {
  app.get('/api/ws/finance/summary', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const d = z.object({ days: z.coerce.number().int().min(1).max(366).optional() }).parse(req.query);
    return financeSummary(ctx.workspaceId, d.days ?? 30);
  });

  app.get('/api/ws/finance/settings', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    return getInvoiceSettings(ctx.workspaceId);
  });

  app.put('/api/ws/finance/settings', async (req) => {
    const ctx = await wsAuth(req, 'workspace.update');
    const b = z
      .object({
        seller_title: z.string().trim().max(200).nullable().optional(),
        tax_office: z.string().trim().max(120).nullable().optional(),
        tax_no: z.string().trim().max(20).nullable().optional(),
        address: z.string().trim().max(500).nullable().optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        email: z.string().trim().max(200).nullable().optional(),
        default_vat_rate: z.number().min(0).max(100).nullable().optional(),
        prices_include_vat: z.boolean().optional(),
      })
      .parse(req.body);
    await q(
      `INSERT INTO invoice_settings(workspace_id,seller_title,tax_office,tax_no,address,phone,email,default_vat_rate,prices_include_vat,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
       ON CONFLICT (workspace_id) DO UPDATE SET seller_title=$2,tax_office=$3,tax_no=$4,address=$5,phone=$6,email=$7,default_vat_rate=$8,prices_include_vat=$9,updated_at=now()`,
      [ctx.workspaceId, b.seller_title ?? null, b.tax_office ?? null, b.tax_no ?? null, b.address ?? null, b.phone ?? null, b.email ?? null, b.default_vat_rate ?? null, b.prices_include_vat ?? true],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'finance.settings.update' });
    return { ok: true };
  });

  // Faturası olmayan siparişler (site + pazaryeri), en yeni önce
  app.get('/api/ws/finance/uninvoiced', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const site = await q<any>(
      `SELECT 'site' source_type, o.order_no source_id, o.order_no label, o.customer_name, o.city, coalesce(nullif(o.revenue,0),o.total) total, o.paid, coalesce(o.order_date,o.synced_at) order_date, o.status
         FROM site_orders o WHERE o.workspace_id=$1 AND coalesce(o.status,'') !~* '(iptal|cancel)'
          AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.workspace_id=o.workspace_id AND i.source_type='site' AND i.source_id=o.order_no AND i.status<>'cancelled')
        ORDER BY coalesce(o.order_date,o.synced_at) DESC NULLS LAST LIMIT 100`,
      [ctx.workspaceId],
    );
    const mp = await q<any>(
      `SELECT 'marketplace' source_type, o.id::text source_id, o.provider || ' ' || coalesce(o.order_number,'') label, o.customer_name, o.city, o.total, NULL::boolean paid, coalesce(o.order_date,o.created_at) order_date, o.status
         FROM marketplace_orders o WHERE o.workspace_id=$1 AND coalesce(o.status,'') !~* '(cancel|iptal|return|iade|unsupplied)'
          AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.workspace_id=o.workspace_id AND i.source_type='marketplace' AND i.source_id=o.id::text AND i.status<>'cancelled')
        ORDER BY coalesce(o.order_date,o.created_at) DESC NULLS LAST LIMIT 100`,
      [ctx.workspaceId],
    );
    return [...site, ...mp].sort((a, b) => String(b.order_date ?? '').localeCompare(String(a.order_date ?? ''))).slice(0, 150);
  });

  app.get('/api/ws/invoices', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    return q(
      `SELECT id,source_type,source_label,status,invoice_no,invoice_date,buyer_name,subtotal,vat_total,total,currency,created_at,issued_at FROM invoices
        WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 200`,
      [ctx.workspaceId],
    );
  });

  app.get('/api/ws/invoices/:id', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const inv = await one<any>('SELECT * FROM invoices WHERE id=$1 AND workspace_id=$2', [idParam(req), ctx.workspaceId]);
    if (!inv) throw notFound();
    return { ...inv, seller: await getInvoiceSettings(ctx.workspaceId) };
  });

  // Siparişten taslak fatura: satırlar siparişten, KDV oranı satıcı ayarından (yoksa hata)
  app.post('/api/ws/invoices/from-order', async (req) => {
    const ctx = await wsAuth(req, 'quotes.create');
    const b = z.object({ source_type: z.enum(['site', 'marketplace']), source_id: z.string().min(1).max(100) }).parse(req.body);
    const st = await getInvoiceSettings(ctx.workspaceId);
    if (st.default_vat_rate == null) throw bad('Önce Mali işler → Ayarlar bölümünden varsayılan KDV oranını girin (mali müşavirinizle doğrulayın).');
    const vat = Number(st.default_vat_rate);
    let buyer = '', label = '', lines: Line[] = [];
    if (b.source_type === 'site') {
      const o = await one<any>('SELECT * FROM site_orders WHERE workspace_id=$1 AND order_no=$2', [ctx.workspaceId, b.source_id]);
      if (!o) throw notFound('Sipariş bulunamadı.');
      const amount = Number((Number(o.revenue) > 0 ? o.revenue : o.total) ?? 0);
      if (!(amount > 0)) throw bad('Bu siparişte tutar yok; taslağı elle oluşturun.');
      const desc = (o.lines ?? [])
        .map((l: any) => `${l.qty ?? 1}× ${[l.code, l.color].filter(Boolean).join(' ') || 'Plise perde'} ${l.width ?? '?'}×${l.height ?? '?'} cm`)
        .join('; ')
        .slice(0, 280);
      buyer = o.customer_name ?? 'Müşteri';
      label = `Site ${o.order_no}`;
      lines = [{ description: `Plise perde (sipariş ${o.order_no})${desc ? ': ' + desc : ''}`.slice(0, 300), qty: 1, unit_price: amount, vat_rate: vat }];
    } else {
      const o = await one<any>('SELECT * FROM marketplace_orders WHERE workspace_id=$1 AND id::text=$2', [ctx.workspaceId, b.source_id]);
      if (!o) throw notFound('Sipariş bulunamadı.');
      buyer = o.customer_name ?? 'Müşteri';
      label = `${o.provider} ${o.order_number ?? ''}`.trim();
      const items = (o.items ?? []).filter((i: any) => i && (i.price != null || o.total != null));
      lines = items.length && items.every((i: any) => i.price != null)
        ? items.map((i: any) => ({ description: String([i.name, i.size, i.color].filter(Boolean).join(' ') || 'Ürün').slice(0, 300), qty: Number(i.qty ?? 1) || 1, unit_price: Number(i.price), vat_rate: vat }))
        : [{ description: `Sipariş ${o.order_number ?? ''}`.trim(), qty: 1, unit_price: Number(o.total ?? 0), vat_rate: vat }];
      if (!lines.some((l) => l.unit_price > 0)) throw bad('Bu siparişte tutar yok; taslağı elle oluşturun.');
    }
    const c = computeLines(lines, st.prices_include_vat !== false);
    try {
      const r = await one<{ id: string }>(
        `INSERT INTO invoices(workspace_id,source_type,source_id,source_label,buyer_name,lines,subtotal,vat_total,total,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [ctx.workspaceId, b.source_type, b.source_id, label, buyer, JSON.stringify(c.lines), c.subtotal, c.vat_total, c.total, ctx.userId],
      );
      await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'invoice.draft', targetId: r!.id });
      return { id: r!.id };
    } catch (e: any) {
      if (e?.code === '23505') throw bad('Bu sipariş için zaten bir fatura taslağı veya kesilmiş fatura var.');
      throw e;
    }
  });

  app.post('/api/ws/invoices', async (req) => {
    const ctx = await wsAuth(req, 'quotes.create');
    const b = InvoiceBody.parse(req.body);
    const st = await getInvoiceSettings(ctx.workspaceId);
    const c = computeLines(b.lines, st.prices_include_vat !== false);
    const r = await one<{ id: string }>(
      `INSERT INTO invoices(workspace_id,source_type,buyer_name,buyer_id_no,buyer_tax_office,buyer_address,buyer_email,buyer_phone,lines,subtotal,vat_total,total,note,created_by)
       VALUES ($1,'manual',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [ctx.workspaceId, b.buyer_name, b.buyer_id_no ?? null, b.buyer_tax_office ?? null, b.buyer_address ?? null, b.buyer_email ?? null, b.buyer_phone ?? null, JSON.stringify(c.lines), c.subtotal, c.vat_total, c.total, b.note ?? null, ctx.userId],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'invoice.draft', targetId: r!.id });
    return { id: r!.id };
  });

  // Yalnızca taslak düzenlenebilir
  app.put('/api/ws/invoices/:id', async (req) => {
    const ctx = await wsAuth(req, 'quotes.create');
    const b = InvoiceBody.parse(req.body);
    const st = await getInvoiceSettings(ctx.workspaceId);
    const c = computeLines(b.lines, st.prices_include_vat !== false);
    const r = await one(
      `UPDATE invoices SET buyer_name=$3,buyer_id_no=$4,buyer_tax_office=$5,buyer_address=$6,buyer_email=$7,buyer_phone=$8,lines=$9,subtotal=$10,vat_total=$11,total=$12,note=$13,updated_at=now()
        WHERE id=$1 AND workspace_id=$2 AND status='draft' RETURNING id`,
      [idParam(req), ctx.workspaceId, b.buyer_name, b.buyer_id_no ?? null, b.buyer_tax_office ?? null, b.buyer_address ?? null, b.buyer_email ?? null, b.buyer_phone ?? null, JSON.stringify(c.lines), c.subtotal, c.vat_total, c.total, b.note ?? null],
    );
    if (!r) throw bad('Yalnızca taslak faturalar düzenlenebilir.');
    return { ok: true };
  });

  // Resmi fatura GİB/entegratörde kesildikten sonra numarası girilir
  app.post('/api/ws/invoices/:id/issued', async (req) => {
    const ctx = await wsAuth(req, 'quotes.create');
    const b = z.object({ invoice_no: z.string().trim().min(3).max(40), invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body);
    const r = await one(
      `UPDATE invoices SET status='issued', invoice_no=$3, invoice_date=$4, issued_at=now(), updated_at=now() WHERE id=$1 AND workspace_id=$2 AND status='draft' RETURNING id`,
      [idParam(req), ctx.workspaceId, b.invoice_no, b.invoice_date],
    );
    if (!r) throw bad('Yalnızca taslak faturalar "kesildi" olarak işaretlenebilir.');
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'invoice.issued', targetId: idParam(req), meta: { invoice_no: b.invoice_no } });
    return { ok: true };
  });

  app.post('/api/ws/invoices/:id/cancel', async (req) => {
    const ctx = await wsAuth(req, 'quotes.create');
    const r = await one(`UPDATE invoices SET status='cancelled', updated_at=now() WHERE id=$1 AND workspace_id=$2 AND status<>'cancelled' RETURNING id, invoice_no`, [idParam(req), ctx.workspaceId]);
    if (!r) throw bad('Fatura bulunamadı veya zaten iptal.');
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'invoice.cancel', targetId: idParam(req) });
    return { ok: true };
  });
}
