// Ölçüm: sipariş kaynağı (tıklama, telefon↔WhatsApp, elle) ve ROAS
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, pool, App } from './helpers.js';

let app: App;
beforeAll(async () => { app = await freshApp(); });
afterAll(async () => { await app.close(); await pool.end(); });

describe('Ölçüm', () => {
  it('kaynakları bulur, elle atamayı kabul eder ve ROAS hesaplar', async () => {
    const { c, wsId } = await signup(app, 'olcum@test.local', 'Ölçüm Marka');
    // 1) Meta tıklamalı site siparişi, 2) WhatsApp'tan yazan müşterinin siparişi, 3) bilinmeyen
    await pool.query(`INSERT INTO site_orders(workspace_id,order_no,status,customer_name,phone,total,revenue,attribution,order_date) VALUES
      ($1,'A1','Yeni','Ali','0532 111 22 33',1000,0,'{"meta_click":true}',now()),
      ($1,'A2','Yeni','Veli','+90 533 444 55 66',2000,0,'{}',now()),
      ($1,'A3','Yeni','Ayşe','05349998877',3000,0,'{}',now())`, [wsId]);
    const ct = await pool.query(`INSERT INTO contacts(workspace_id,name,phone,source) VALUES ($1,'Veli','+905334445566','whatsapp') RETURNING id`, [wsId]);
    await pool.query(`INSERT INTO conversations(workspace_id,channel,contact_id,created_at) VALUES ($1,'whatsapp',$2,now() - interval '2 days')`, [wsId, ct.rows[0].id]);
    await pool.query(`INSERT INTO ad_metrics(workspace_id,source,platform,date,campaign,spend,clicks,currency) VALUES ($1,'csv_import','meta',current_date,'K1',1000,50,'TRY')`, [wsId]);

    let m = (await c.get('/api/ws/finance/measurement?days=30')).json;
    expect(m.totals.revenue).toBe(6000);
    const ch = Object.fromEntries(m.channels.map((x: any) => [x.channel, x.revenue]));
    expect(ch['Meta reklam']).toBe(1000);
    expect(ch['WhatsApp']).toBe(2000);
    expect(ch['Bilinmiyor']).toBe(3000);
    expect(m.roas.meta_strict.value).toBe(1);
    expect(m.roas.meta_broad.value).toBe(3);

    const list = (await c.get('/api/ws/finance/orders-attributed?only_unknown=1')).json;
    expect(list.orders.length).toBe(1);
    expect((await c.put('/api/ws/finance/order-channel', { ref: 'site:A3', channel: 'Instagram' })).status).toBe(200);
    m = (await c.get('/api/ws/finance/measurement?days=30')).json;
    expect(m.totals.unknown_orders).toBe(0);
    expect(m.roas.meta_broad.value).toBe(6);
    // Başka marka siparişin kaynağını değiştiremez
    const other = await signup(app, 'baska@test.local', 'Başka');
    expect((await other.c.put('/api/ws/finance/order-channel', { ref: 'site:A3', channel: 'Google' })).status).toBe(400);
  });
});
