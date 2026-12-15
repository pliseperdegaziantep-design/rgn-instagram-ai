// Web sitesi sipariş paneli (ör. pliseperdegaziantep.com/panel) — SALT OKUNUR senkron.
// Kullanıcı panel kullanıcı adı/şifresini kendisi girer (şifreli saklanır). RGN panelde hiçbir şeyi değiştirmez:
// yalnızca /api/panel/orders ve /api/panel/measurement okunur. Kimlik/vergi numarası gibi alanlar hiç kaydedilmez.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, encrypt, decrypt, HttpError } from './http.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';

const PROVIDER = 'site_orders';
const Creds = z.object({
  site_url: z.string().trim().url('Site adresini https:// ile yazın').regex(/^https:\/\//, 'Site adresi https ile başlamalı').max(200),
  username: z.string().trim().min(2).max(100),
  password: z.string().min(4).max(200),
});
type CredT = z.infer<typeof Creds> & { session?: string };

const base = (u: string) => new URL(u).origin;

async function login(c: CredT): Promise<string> {
  const b = base(c.site_url);
  const r = await fetch(`${b}/api/panel/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: b, 'user-agent': 'RGN-AI/1.0 (salt okunur senkron)' },
    body: JSON.stringify({ role: 'admin', username: c.username, password: c.password }),
    signal: AbortSignal.timeout(20000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Giriş başarısız (${r.status})`);
  const sc = (r.headers as any).getSetCookie?.() ?? [r.headers.get('set-cookie') ?? ''];
  const tok = sc.join(';').match(/pp_panel_session=([^;]+)/)?.[1];
  if (!tok) throw new Error('Panel oturumu alınamadı.');
  return tok;
}

async function panelGet(c: CredT, path: string, save: (s: string) => Promise<void>): Promise<any> {
  const b = base(c.site_url);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!c.session) { c.session = await login(c); await save(c.session); }
    const r = await fetch(`${b}${path}`, { headers: { cookie: `pp_panel_session=${c.session}`, 'user-agent': 'RGN-AI/1.0 (salt okunur senkron)' }, signal: AbortSignal.timeout(30000) });
    if (r.status === 401) { c.session = undefined; continue; }
    const j: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.error ?? `${path} ${r.status}`);
    return j;
  }
  throw new Error('Panel oturumu yenilenemedi.');
}

const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: any, n = 200) => (v == null ? null : String(v).slice(0, n));

function sanitize(o: any) {
  const p = o.product ?? {};
  const lines = (Array.isArray(o.measurements) ? o.measurements : []).slice(0, 40).map((l: any) => ({
    line: num(l.line), code: str(l.productCode, 60), color: str(l.colorName, 60), fabric: str(l.fabric, 80),
    width: num(l.widthCm), height: num(l.heightCm), qty: num(l.quantity) ?? 1, m2: num(l.totalM2 ?? l.m2),
    mount: str(l.mount, 40), glass: str(l.caseSystem, 40), profile: str(l.profile, 40),
  }));
  const cards = (Array.isArray(p.measurementCards) ? p.measurementCards : []).slice(0, 12).map((k: any) => ({
    panel: num(k.panel), width: num(k.widthCm), height: num(k.heightCm), prod_width: num(k.productionWidthCm), opener: !!k.opener,
  }));
  const addr = String(p.deliveryAddress ?? '');
  const city = addr.match(/\/\s*([^/\d]+?)(\s+\d{5})?\s*$/)?.[1]?.trim() ?? (String(p.installationPlace ?? '').toLocaleLowerCase('tr-TR').includes('gaziantep') ? 'Gaziantep' : null);
  const j = p.customerJourney ?? {}; const a = p.adAttribution ?? {};
  const touch = j.last_touch ?? j.first_touch ?? a ?? {};
  const attribution = {
    source: str(touch.utm_source ?? touch.source ?? a.utm_source, 60), medium: str(touch.utm_medium ?? touch.medium ?? a.utm_medium, 60),
    campaign: str(touch.utm_campaign ?? touch.campaign ?? a.utm_campaign, 120), google_click: !!(touch.gclid || touch.gbraid || touch.wbraid || a.gclid),
    meta_click: !!(touch.fbclid || a.fbclid),
  };
  return {
    order_no: String(o.order_no ?? o.orderNo ?? '').trim(),
    status: str(o.status, 60), source: str(o.source, 80),
    customer_name: str(o.customer?.name, 120), phone: str(o.customer?.phone, 30), city: str(city, 60),
    delivery: str(p.deliveryMethod ?? p.priceType ?? p.installationPlace, 80), payment: str(p.paymentMethod, 120),
    total: num(o.totals?.grandTotal), m2: num(o.totals?.m2), quantity: num(o.totals?.quantity),
    lines, cards, attribution, order_date: o.createdAt ?? o.created_at ?? null,
  };
}

async function loadConn(id: string) {
  const c = await one<any>(`SELECT * FROM connections WHERE id=$1 AND provider=$2`, [id, PROVIDER]);
  if (!c?.token_enc) return null;
  return { conn: c, cred: JSON.parse(decrypt(c.token_enc)) as CredT };
}

export async function syncSiteOrders(connectionId: string) {
  const L = await loadConn(connectionId);
  if (!L) return { orders: 0 };
  const { conn, cred } = L;
  const save = async (s: string) => { await q(`UPDATE connections SET token_enc=$2, updated_at=now() WHERE id=$1`, [conn.id, encrypt(JSON.stringify({ ...cred, session: s }))]); };
  try {
    const rows: any[] = await panelGet(cred, '/api/panel/orders', save);
    if (!Array.isArray(rows)) throw new Error('Sipariş listesi beklenen biçimde değil.');
    let money = new Map<string, { revenue: number | null; paid: boolean }>();
    let moneyOk = true;
    try {
      const m = await panelGet(cred, '/api/panel/measurement', save);
      for (const r of m?.rows ?? []) money.set(String(r.order_no), { revenue: num(r.revenue), paid: !!r.payment_received });
    } catch { money = new Map(); moneyOk = false; } // tahsilat ekranı hata verdi: eski tahsilat bilgisi korunur
    let n = 0;
    for (const o of rows) {
      const s = sanitize(o);
      if (!/^\d{3,10}$/.test(s.order_no)) continue;
      const mo = money.get(s.order_no);
      await q(
        `INSERT INTO site_orders(workspace_id,connection_id,order_no,status,source,customer_name,phone,city,delivery,payment,total,m2,quantity,lines,cards,attribution,revenue,paid,order_date,synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,now())
         ON CONFLICT (workspace_id,order_no) DO UPDATE SET status=EXCLUDED.status, source=EXCLUDED.source, customer_name=EXCLUDED.customer_name, phone=EXCLUDED.phone,
           city=EXCLUDED.city, delivery=EXCLUDED.delivery, payment=EXCLUDED.payment, total=EXCLUDED.total, m2=EXCLUDED.m2, quantity=EXCLUDED.quantity, lines=EXCLUDED.lines,
           cards=EXCLUDED.cards, attribution=EXCLUDED.attribution, revenue=CASE WHEN $20::boolean THEN EXCLUDED.revenue ELSE site_orders.revenue END, paid=CASE WHEN $20::boolean THEN EXCLUDED.paid ELSE site_orders.paid END, order_date=coalesce(EXCLUDED.order_date, site_orders.order_date), synced_at=now()`,
        [conn.workspace_id, conn.id, s.order_no, s.status, s.source, s.customer_name, s.phone, s.city, s.delivery, s.payment, s.total, s.m2, s.quantity,
          JSON.stringify(s.lines), JSON.stringify(s.cards), JSON.stringify(s.attribution), mo?.revenue ?? null, mo?.paid ?? null, s.order_date, moneyOk],
      );
      n++;
    }
    await q(`UPDATE connections SET status='connected', last_sync_at=now(), last_error=NULL WHERE id=$1`, [conn.id]);
    return { orders: n };
  } catch (e: any) {
    await q(`UPDATE connections SET last_error=$2 WHERE id=$1`, [conn.id, String(e?.message ?? e).slice(0, 300)]);
    throw e;
  }
}

registerJob('site_orders_sync', async (p: { connectionId: string }) => { await syncSiteOrders(p.connectionId); });
registerJob('site_orders_sync_all', async () => {
  for (const c of await q<any>(`SELECT id, workspace_id FROM connections WHERE provider=$1 AND status='connected'`, [PROVIDER]))
    await enqueue('site_orders_sync', { connectionId: c.id }, { workspaceId: c.workspace_id, key: `so:${c.id}:${Math.floor(Date.now() / 1800000)}`, maxAttempts: 1 }).catch(() => {});
});

// ---- Ölçü kontrolü: olağan dışı ölçüleri işaretle (karar insanda) ----
type Flag = { level: 'warn' | 'info'; text: string };
export function measureFlags(o: any): Flag[] {
  const out: Flag[] = [];
  const lines: any[] = o.lines ?? [];
  const cards: any[] = o.cards ?? [];
  for (const l of lines) {
    const tag = `${l.line ?? ''}. satır ${l.width}×${l.height} cm`;
    if (!l.width || !l.height) { out.push({ level: 'warn', text: `${tag}: ölçü eksik` }); continue; }
    if (l.width < 20 || l.height < 20) out.push({ level: 'warn', text: `${tag}: çok küçük ölçü (cm yerine mm/inç yazılmış olabilir)` });
    if (l.width > 300 || l.height > 300) out.push({ level: 'warn', text: `${tag}: çok büyük ölçü (mm yazılmış olabilir)` });
    if (l.height / l.width > 5 || l.width / l.height > 5) out.push({ level: 'warn', text: `${tag}: en/boy oranı olağan dışı (en ve boy yer değiştirmiş olabilir)` });
    if ((l.qty ?? 1) > 12) out.push({ level: 'info', text: `${tag}: adet yüksek (${l.qty})` });
  }
  const hs = cards.map((k) => k.height).filter((h) => h > 0);
  if (hs.length >= 2 && Math.max(...hs) - Math.min(...hs) > 2) out.push({ level: 'warn', text: `Cam balkon kanatlarında yükseklik farkı ${Math.max(...hs) - Math.min(...hs)} cm (yerinde teyit önerilir)` });
  const ws = cards.map((k) => k.width).filter((w) => w > 0);
  if (ws.length >= 2 && Math.max(...ws) - Math.min(...ws) > 8) out.push({ level: 'info', text: `Kanat genişlikleri arasında ${Math.max(...ws) - Math.min(...ws)} cm fark var` });
  return out;
}

const ISSUE_TYPES = ['En/boy yer değiştirdi', 'Mm-cm karışıklığı', 'Kasa içi/dışı karışıklığı', 'Kanat sayısı yanlış', 'Yükseklik farkı ölçülmedi', 'Montaj tipi yanlış seçildi', 'Diğer'];

export async function registerSiteOrders(app: FastifyInstance) {
  app.get('/api/ws/site-orders', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const qs = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
    const conn = await one<any>(`SELECT id, display_name, status, last_sync_at, last_error FROM connections WHERE workspace_id=$1 AND provider=$2 ORDER BY created_at DESC LIMIT 1`, [ctx.workspaceId, PROVIDER]);
    const orders = await q<any>(
      `SELECT order_no,status,source,customer_name,phone,city,delivery,payment,total,m2,quantity,lines,cards,attribution,revenue,paid,order_date
         FROM site_orders WHERE workspace_id=$1 AND coalesce(order_date, synced_at) > now() - ($2 || ' days')::interval ORDER BY order_date DESC NULLS LAST LIMIT 500`,
      [ctx.workspaceId, String(qs.days)],
    );
    const issues = await q<any>(`SELECT id, order_no, issue_type, note, solution, created_at FROM site_measure_issues WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 200`, [ctx.workspaceId]);
    const top = await q<any>(`SELECT issue_type, count(*)::int n FROM site_measure_issues WHERE workspace_id=$1 GROUP BY 1 ORDER BY 2 DESC`, [ctx.workspaceId]);
    return { connection: conn, orders: orders.map((o) => ({ ...o, flags: measureFlags(o) })), issues, top_issues: top, issue_types: ISSUE_TYPES };
  });

  app.post('/api/ws/site-orders/connect', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const c = Creds.parse(req.body);
    let session: string;
    try { session = await login(c); } catch (e: any) { throw new HttpError(400, `Panele giriş doğrulanamadı: ${String(e?.message ?? e).slice(0, 200)}`, 'SITE_AUTH'); }
    const host = new URL(c.site_url).host;
    const conn = await one<any>(
      `INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id,token_enc) VALUES ($1,$2,'connected',$3,$4,$5)
       ON CONFLICT (workspace_id,provider,external_account_id) DO UPDATE SET status='connected', token_enc=EXCLUDED.token_enc, last_error=NULL, updated_at=now() RETURNING id`,
      [ctx.workspaceId, PROVIDER, `Site sipariş paneli (${host})`, `${PROVIDER}:${host}`, encrypt(JSON.stringify({ ...c, session }))],
    );
    await enqueue('site_orders_sync', { connectionId: conn.id }, { workspaceId: ctx.workspaceId, key: `so:${conn.id}:first:${Date.now()}`, maxAttempts: 2 });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'site_orders.connect', meta: { host } });
    return { id: conn.id };
  });

  app.post('/api/ws/site-orders/sync', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const c = await one<any>(`SELECT id FROM connections WHERE workspace_id=$1 AND provider=$2 AND status='connected' LIMIT 1`, [ctx.workspaceId, PROVIDER]);
    if (!c) throw bad('Site sipariş paneli bağlı değil.');
    return syncSiteOrders(c.id).catch((e) => { throw bad(`Senkron başarısız: ${String(e?.message ?? e).slice(0, 200)}`); });
  });

  app.post('/api/ws/site-orders/issues', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const b = z.object({
      order_no: z.string().trim().max(20).optional().or(z.literal('')),
      issue_type: z.string().trim().min(2).max(80),
      note: z.string().trim().max(500).optional().or(z.literal('')),
      solution: z.string().trim().max(500).optional().or(z.literal('')),
    }).parse(req.body);
    const r = await one<any>(`INSERT INTO site_measure_issues(workspace_id,order_no,issue_type,note,solution,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [ctx.workspaceId, b.order_no || null, b.issue_type, b.note || null, b.solution || null, ctx.userId]);
    return { id: r.id };
  });

  app.delete('/api/ws/site-orders/issues/:id', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const id = z.string().uuid().parse((req.params as any).id);
    await q(`DELETE FROM site_measure_issues WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId]);
    return { ok: true };
  });
}
