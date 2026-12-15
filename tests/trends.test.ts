// Trend radarı: kaynak doğrulama, rakip medya kanıtı, içerik taslağına dönüştürme, yalıtım. (Sahte YZ — canlı doğrulama sayılmaz.)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, drain, pool, App, Client } from './helpers.js';

let app: App;
let owner: Client;
let wsId: string;
beforeAll(async () => {
  app = await freshApp();
  const s = await signup(app, 'trend@test.local', 'Plise Trend');
  owner = s.c;
  wsId = s.wsId!;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Trend radarı', () => {
  it('ayarlar kaydedilir; geçersiz web adresi reddedilir', async () => {
    expect((await owner.put('/api/ws/trends/settings', { enabled: true, cadence: 'weekly', topics: ['plise perde'], competitors: [{ name: 'Rakip', website: 'javascript:alert(1)' }], region: 'Türkiye' })).status).toBe(400);
    const r = await owner.put('/api/ws/trends/settings', { enabled: true, cadence: 'weekly', topics: ['plise perde', 'sineklik'], competitors: [{ name: 'Rakip Perde', website: 'rakipperde.com', instagram: '@rakipperde' }], region: 'Gaziantep' });
    expect(r.status).toBe(200);
    const s = (await owner.get('/api/ws/trends/settings')).json;
    expect(s.competitors[0].instagram).toBe('rakipperde');
  });

  it('kaynağı arama sonuçlarında olmayan trend atılır; kaynaklı olan tutulur', async () => {
    const r = await owner.post('/api/ws/trends/scan');
    expect(r.status).toBe(200);
    expect((await owner.post('/api/ws/trends/scan')).status).toBe(409); // aynı anda ikinci tarama yok
    await drain(10);
    const d = (await owner.get('/api/ws/trends')).json;
    expect(d.runs[0].status).toBe('done');
    expect(d.runs[0].kept).toBe(1);
    expect(d.runs[0].dropped).toBe(1);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].evidence[0].url).toBe('https://example.com/test-trend-1');
    expect(d.items[0].is_mock).toBe(true);
  });

  it('gerçek rakip medyasına dayanan trend kabul edilir, araştırma kaydına da düşer', async () => {
    const own = await pool.query(`INSERT INTO ig_accounts(workspace_id,ig_user_id,username,token_enc,status) VALUES ($1,'1','biz','x','connected') RETURNING id`, [wsId]).catch(() => null);
    const c = (await pool.query(`INSERT INTO competitors(workspace_id,username,status) VALUES ($1,'rakipperde','ok') RETURNING id`, [wsId])).rows[0];
    for (let i = 0; i < 6; i++)
      await pool.query(`INSERT INTO competitor_media(workspace_id,competitor_id,ig_media_id,media_type,media_product_type,caption,permalink,posted_at,view_count) VALUES ($1,$2,$3,'VIDEO','REELS',$4,$5,now() - interval '3 days',$6)`, [
        wsId, c.id, 'm' + i, 'Rakip reel ' + i, 'https://instagram.com/p/m' + i, i === 0 ? 90000 : 1000,
      ]);
    void own;
    await pool.query(`DELETE FROM trend_items WHERE workspace_id=$1`, [wsId]);
    await owner.post('/api/ws/trends/scan');
    await drain(10);
    const d = (await owner.get('/api/ws/trends')).json;
    const comp = d.items.find((x: any) => x.kind === 'rakip_hamlesi');
    expect(comp).toBeTruthy();
    expect(comp.evidence[0].media_id).toBe('m0');
    expect(comp.evidence[0].url).toBe('https://instagram.com/p/m0');
    const research = (await pool.query(`SELECT summary FROM research_items WHERE workspace_id=$1`, [wsId])).rows;
    expect(research.some((x) => x.summary.includes('[Trend radarı]'))).toBe(true);
  });

  it('trend içerik taslağına dönüşür (yayın değil, taslak) ve kaynaklar metinde yer alır', async () => {
    const d = (await owner.get('/api/ws/trends?status=new')).json;
    const r = await owner.post(`/api/ws/trends/${d.items[0].id}/adopt`);
    expect(r.status).toBe(200);
    const ci = (await pool.query(`SELECT status, format, body FROM content_items WHERE id=$1`, [r.json.content_item_id])).rows[0];
    expect(ci.status).toBe('draft');
    expect(ci.body).toContain('KAYNAKLAR');
    const again = await owner.post(`/api/ws/trends/${d.items[0].id}/adopt`);
    expect(again.json.content_item_id).toBe(r.json.content_item_id);
    const { growthContext } = await import('../server/growth.js');
    expect(await growthContext(wsId)).toContain('GÜNCEL TREND');
  });

  it('başka marka trendleri göremez ve değiştiremez', async () => {
    const o = await signup(app, 'trend-other@test.local', 'Başka');
    expect((await o.c.get('/api/ws/trends')).json.items).toEqual([]);
    const id = (await pool.query(`SELECT id FROM trend_items WHERE workspace_id=$1 LIMIT 1`, [wsId])).rows[0].id;
    expect((await o.c.post(`/api/ws/trends/${id}/dismiss`)).status).toBe(404);
    expect((await o.c.post(`/api/ws/trends/${id}/adopt`)).status).toBe(404);
  });
});

describe('Trend radarı dayanıklılığı', () => {
  it('kesik yanıttan tamamlanmış trendler kurtarılır, yarım kalan atılır', async () => {
    const { salvageObjects } = await import('../server/trends.js');
    const txt = '{"trends":[{"title":"A \\"tırnak\\" }","n":1},{"title":"B","x":{"y":2}},{"title":"yarım", "summ';
    const out = salvageObjects(txt) as any[];
    expect(out.map((o) => o.title)).toEqual(['A "tırnak" }', 'B']);
  });
  it('başarısız tarama zamanlayıcıyı saatlik tekrar denemeye sokmaz', async () => {
    const { scheduleTrendScans } = await import('../server/trends.js');
    await pool.query(`UPDATE workspaces SET industry='perde' WHERE id=$1`, [wsId]);
    await pool.query(`DELETE FROM trend_runs WHERE workspace_id=$1`, [wsId]);
    await pool.query(`INSERT INTO trend_runs(workspace_id,status,error) VALUES ($1,'failed','x')`, [wsId]);
    await scheduleTrendScans();
    const n = (await pool.query(`SELECT count(*)::int n FROM trend_runs WHERE workspace_id=$1`, [wsId])).rows[0].n;
    expect(n).toBe(1);
  });
});
