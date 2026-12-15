// Mali işler: KDV hesabı, siparişten taslak, tekil taslak, kesildi işareti, marka izolasyonu ve rapora gerçek satışların girmesi.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, pool, App } from './helpers.js';
import { computeLines } from '../server/finance.js';
import { computeReport } from '../server/reports.js';

let app: App;
beforeAll(async () => { app = await freshApp(); });
afterAll(async () => { await app.close(); await pool.end(); });

describe('Mali işler', () => {
  it('KDV dahil fiyattan KDV ayrıştırır', () => {
    const c = computeLines([{ description: 'Plise', qty: 2, unit_price: 600, vat_rate: 20 }], true);
    expect(c.total).toBe(1200);
    expect(c.subtotal).toBe(1000);
    expect(c.vat_total).toBe(200);
    const d = computeLines([{ description: 'Plise', qty: 1, unit_price: 1000, vat_rate: 20 }], false);
    expect(d.total).toBe(1200);
  });

  it('KDV oranı yokken siparişten taslak oluşturmaz; sonra oluşturur, ikinciyi engeller, kesildi işaretler', async () => {
    const { c, wsId } = await signup(app, 'mali@test.local', 'Mali Marka');
    await pool.query(`INSERT INTO site_orders(workspace_id,order_no,status,customer_name,total,revenue,lines,order_date) VALUES ($1,'S-1','Yeni','Ayşe Y',1200,0,'[{"qty":2,"code":"Nova","width":80,"height":150}]',now())`, [wsId]);
    let un = await c.get('/api/ws/finance/uninvoiced');
    expect(un.json.length).toBe(1);
    expect((await c.post('/api/ws/invoices/from-order', { source_type: 'site', source_id: 'S-1' })).status).toBe(400);
    expect((await c.put('/api/ws/finance/settings', { seller_title: 'Test Ltd', default_vat_rate: 20, prices_include_vat: true })).status).toBe(200);
    const r = await c.post('/api/ws/invoices/from-order', { source_type: 'site', source_id: 'S-1' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const inv = (await c.get(`/api/ws/invoices/${r.json.id}`)).json;
    expect(Number(inv.total)).toBe(1200);
    expect(Number(inv.vat_total)).toBe(200);
    expect(inv.status).toBe('draft');
    expect((await c.post('/api/ws/invoices/from-order', { source_type: 'site', source_id: 'S-1' })).status).toBe(400);
    un = await c.get('/api/ws/finance/uninvoiced');
    expect(un.json.length).toBe(0);
    expect((await c.post(`/api/ws/invoices/${r.json.id}/issued`, { invoice_no: 'GIB2026000000001', invoice_date: '2026-11-24' })).status).toBe(200);
    expect((await c.put(`/api/ws/invoices/${r.json.id}`, { buyer_name: 'X', lines: [{ description: 'a', qty: 1, unit_price: 1, vat_rate: 20 }] })).status).toBe(400);
    const sum = (await c.get('/api/ws/finance/summary')).json;
    expect(sum.sales.site.orders).toBe(1);
    expect(sum.invoices.issued).toBe(1);
    expect(sum.previous_period).toBeTruthy();
    expect(sum.cancellations.site.orders).toBe(0);
    expect(sum.site_by_source.length).toBe(1);
    expect(sum.sales.site.total).toBe(1200);
    const rep = await computeReport(wsId!, 30);
    expect(rep.revenue.site_orders.orders).toBe(1);
    // Başka marka göremez
    const other = await signup(app, 'diger@test.local', 'Diğer');
    expect((await other.c.get(`/api/ws/invoices/${r.json.id}`)).status).toBe(404);
    expect((await other.c.post(`/api/ws/invoices/${r.json.id}/cancel`)).status).toBe(400);
  });

  it('mali müşavir asistanı ve avukat sohbet eder', async () => {
    const { c } = await signup(app, 'personel2@test.local', 'P2');
    expect((await c.post('/api/ws/staff/accountant/chat', { message: 'Mali durum?' })).status).toBe(200);
    expect((await c.post('/api/ws/staff/lawyer/chat', { message: 'Güvenlik kontrol listesi' })).status).toBe(200);
  });
});
