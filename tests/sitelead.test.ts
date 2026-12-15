// RGN AI -> site Müşteri Talepleri köprüsü: tarama, imzalı gönderim, KVKK alan sınırı, yeniden deneme, durum eşitleme, liste ucu.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import crypto from 'node:crypto';
import { freshApp, signup, pool, App } from './helpers.js';
import { sweepSiteLeads, sendSiteLead, syncSiteLeadStatus, siteLeadConfig, shortIstek, placeFrom, SITE_STAGES, CHANNEL_MAP } from '../server/sitelead.js';

const SECRET = 'test-secret-0123456789abcdef0123456789';
let app: App;
beforeAll(async () => { app = await freshApp(); });
afterAll(async () => { await app.close(); await pool.end(); });
afterEach(() => { delete process.env.SITE_LEAD_SECRET; delete process.env.SITE_LEAD_WORKSPACE; delete process.env.SITE_LEAD_URL; });

function fakeSite(respond: (url: string, body: any) => { status: number; json: any }) {
  const calls: { url: string; headers: Record<string, string>; raw: string; body: any }[] = [];
  const f = (async (url: any, init: any) => {
    const raw = String(init.body);
    const body = JSON.parse(raw);
    calls.push({ url: String(url), headers: init.headers, raw, body });
    const r = respond(String(url), body);
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { f, calls };
}

describe('site talep köprüsü', () => {
  it('yardımcılar: kısa istek kişisel veri taşımaz, konum ayrışır, aşamalar sitedekiyle aynı', () => {
    const msg = '[Site satış botu] Yeni müşteri talebi\nAd: Ayşe Yılmaz\nTelefon: +905321234567\nKonum: Şahinbey / Gaziantep\nNot: Salon için keşif, ayse@ornek.com 0532 123 45 67\n\n--- Sohbet ---\nZiyaretçi: gizli dökümler';
    const ist = shortIstek(msg);
    expect(ist).toContain('Salon için keşif');
    expect(ist).not.toMatch(/Ayşe|0532|ayse@|dökümler|905321234567/);
    expect(placeFrom(msg)).toEqual({ district: 'Şahinbey', city: 'Gaziantep' });
    expect(placeFrom('Konum: belirtilmedi', 'Ankara')).toEqual({ district: '', city: 'Ankara' });
    expect(SITE_STAGES.map((s) => s[1])).toEqual(['Yeni talep', 'Arandı', 'Keşif/ölçü planlandı', 'Teklif verildi', 'Siparişe döndü', 'Olmadı']);
    expect(CHANNEL_MAP.site_chat).toBe('site_sohbet');
    expect(CHANNEL_MAP.instagram_comment).toBeUndefined();
    expect(siteLeadConfig({})).toBeNull();
    expect(siteLeadConfig({ SITE_LEAD_SECRET: SECRET, SITE_LEAD_WORKSPACE: 'x' })).toBeNull();
    expect(siteLeadConfig({ SITE_LEAD_SECRET: SECRET, SITE_LEAD_WORKSPACE: '00000000-0000-0000-0000-000000000001' })?.url).toBe('https://pliseperdegaziantep.com/api/crm/intake/rgn');
  });

  it('ayar yoksa hiçbir şey kuyruğa girmez; ayar varsa telefonlu talep imzalı ve yalnız gerekli alanlarla gider', async () => {
    const { c, wsId } = await signup(app, 'talep@test.local', 'Plise Marka');
    const r = await c.post('/api/ws/inbox', { name: 'Ayşe Yılmaz', phone: '0532 123 45 67', email: 'ayse@ornek.com', message: 'Salon camı için keşif istiyorum, 0532 123 45 67', channel: 'phone' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    // telefonsuz görüşme ve kapsam dışı kanal gönderilmez
    await c.post('/api/ws/inbox', { name: 'Eposta Kişi', email: 'x@ornek.com', message: 'bilgi', channel: 'manual' });
    expect(await sweepSiteLeads()).toBe(0);

    process.env.SITE_LEAD_SECRET = SECRET;
    process.env.SITE_LEAD_WORKSPACE = wsId!;
    expect(await sweepSiteLeads()).toBe(1);
    expect(await sweepSiteLeads()).toBe(0); // ikinci tarama aynı görüşmeyi tekrar almaz
    const row = (await pool.query(`SELECT * FROM site_leads WHERE workspace_id=$1`, [wsId])).rows[0];
    expect(row.channel).toBe('telefon');
    expect(row.status).toBe('bekliyor');

    const site = fakeSite(() => ({ status: 200, json: { ok: true, ref: 'AB12CD34EF', duplicate: false, replay: false, stage: 'yeni', assignee: 'esra' } }));
    await sendSiteLead(row.id, siteLeadConfig(), site.f);
    const call = site.calls[0];
    expect(call.url).toBe('https://pliseperdegaziantep.com/api/crm/intake/rgn');
    const ts = call.headers['x-rgn-timestamp'];
    expect(Math.abs(Number(ts) - Date.now() / 1000)).toBeLessThan(5);
    expect(call.headers['x-rgn-signature']).toBe(`sha256=${crypto.createHmac('sha256', SECRET).update(`${ts}.${call.raw}`).digest('hex')}`);
    expect(Object.keys(call.body).sort()).toEqual(['channel', 'city', 'district', 'external_id', 'name', 'need', 'notice', 'phone']);
    expect(call.body.external_id).toBe(row.id);
    expect(call.body.phone).toBe('+905321234567');
    expect(call.raw).not.toContain('ayse@ornek.com');
    expect(call.body.need.message).not.toMatch(/0532/);
    expect(call.body.notice.version).toBeTruthy();
    const after = (await pool.query(`SELECT * FROM site_leads WHERE id=$1`, [row.id])).rows[0];
    expect(after.status).toBe('iletildi');
    expect(after.site_ref).toBe('AB12CD34EF');
    expect(after.site_assignee).toBe('esra');

    // zaten iletilmiş talep ikinci kez gönderilmez
    await sendSiteLead(row.id, siteLeadConfig(), site.f);
    expect(site.calls.length).toBe(1);

    // liste ucu: ad/telefon contacts'tan, aşama adları sitedekiyle aynı
    const list = await c.get('/api/ws/site-leads');
    expect(list.status).toBe(200);
    expect(list.json.bridge.enabled).toBe(true);
    expect(list.json.items[0]).toMatchObject({ site_ref: 'AB12CD34EF', site_stage: 'yeni', name: 'Ayşe Yılmaz', status: 'iletildi' });
    expect(list.json.stages[0]).toEqual(['yeni', 'Yeni talep']);

    // durum eşitleme: site aşaması/sorumlusu buraya gelir
    const st = fakeSite((url, body) => ({ status: 200, json: { ok: true, items: body.external_ids.map((id: string) => ({ external_id: id, ref: 'AB12CD34EF', stage: 'kesif', assignee: 'esra', lost_reason: null })) } }));
    expect(await syncSiteLeadStatus(siteLeadConfig(), st.f)).toBe(1);
    expect(st.calls[0].url).toBe('https://pliseperdegaziantep.com/api/crm/intake/rgn/status');
    expect((await pool.query(`SELECT site_stage FROM site_leads WHERE id=$1`, [row.id])).rows[0].site_stage).toBe('kesif');
  });

  it('geçici hata -> hata durumu + yeniden denenir; 422 -> kalıcı; elle tekrar dene', async () => {
    const { c, wsId } = await signup(app, 'hata@test.local', 'Hata Marka');
    process.env.SITE_LEAD_SECRET = SECRET;
    process.env.SITE_LEAD_WORKSPACE = wsId!;
    await c.post('/api/ws/inbox', { name: 'Mehmet Kaya', phone: '05551112233', message: 'Kargo ile Nova', channel: 'whatsapp_manual' });
    await c.post('/api/ws/inbox', { name: 'Ali Can', phone: '05551112244', message: 'Bilgi', channel: 'instagram_manual' });
    expect(await sweepSiteLeads()).toBe(2);
    const rows = (await pool.query(`SELECT id, channel FROM site_leads WHERE workspace_id=$1 ORDER BY created_at`, [wsId])).rows;
    expect(rows.map((r) => r.channel).sort()).toEqual(['instagram', 'whatsapp']);

    const down = fakeSite(() => ({ status: 503, json: { ok: false, error: 'CRM yanıt vermiyor', code: 'db' } }));
    await expect(sendSiteLead(rows[0].id, siteLeadConfig(), down.f)).rejects.toThrow();
    let r0 = (await pool.query(`SELECT * FROM site_leads WHERE id=$1`, [rows[0].id])).rows[0];
    expect(r0.status).toBe('hata');
    expect(r0.attempts).toBe(1);

    const bad = fakeSite(() => ({ status: 422, json: { ok: false, error: 'Geçerli cep telefonu yok.' } }));
    await expect(sendSiteLead(rows[1].id, siteLeadConfig(), bad.f)).rejects.toThrow();
    const r1 = (await pool.query(`SELECT * FROM site_leads WHERE id=$1`, [rows[1].id])).rows[0];
    expect(r1.status).toBe('gecersiz');
    expect(r1.last_error).toContain('Geçerli cep telefonu yok');

    const retry = await c.post(`/api/ws/site-leads/${rows[0].id}/retry`, {});
    expect(retry.status, JSON.stringify(retry.json)).toBe(200);
    r0 = (await pool.query(`SELECT * FROM site_leads WHERE id=$1`, [rows[0].id])).rows[0];
    expect(r0.status).toBe('bekliyor');
    const ok = fakeSite(() => ({ status: 200, json: { ok: true, ref: 'ZZ99', duplicate: true, stage: 'iletisim', assignee: 'esra' } }));
    await sendSiteLead(rows[0].id, siteLeadConfig(), ok.f);
    r0 = (await pool.query(`SELECT * FROM site_leads WHERE id=$1`, [rows[0].id])).rows[0];
    expect(r0).toMatchObject({ status: 'iletildi', site_ref: 'ZZ99', site_duplicate: true, site_stage: 'iletisim' });

    // başka çalışma alanı bu talepleri göremez/yeniden deneyemez
    const other = await signup(app, 'baska@test.local', 'Baska Marka');
    expect((await other.c.get('/api/ws/site-leads')).json.items.length).toBe(0);
    expect((await other.c.post(`/api/ws/site-leads/${rows[1].id}/retry`, {})).status).toBe(404);
    expect((await other.c.get('/api/ws/site-leads')).json.bridge.enabled).toBe(false);
  });
});
