// Aşama 3–6 kabul testleri. YZ çağrıları SAHTE (mock) sağlayıcıyla yapılır; gerçek entegrasyon doğrulaması sayılmaz.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { freshApp, signup, Client, drain, pool, multipart, App } from './helpers.js';
import { zonedToUtc } from '../server/time.js';
import { calculateQuote, RuleSetSchema } from '../server/pricing.js';
import { runOnce } from '../server/jobs.js';
import { enqueue } from '../server/jobs.js';

let app: App;
beforeAll(async () => {
  app = await freshApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const RULES = {
  currency: 'TRY',
  products: [
    { code: 'PLISE', name: 'Plise perde', unit: 'm2', unit_price: 1000, min_area_m2: 0.5 },
    { code: 'KORNIS', name: 'Korniş', unit: 'mt', unit_price: 150 },
  ],
  extras: [
    { code: 'MONTAJ', name: 'Montaj', type: 'per_item', amount: 100 },
    { code: 'INDIRIM', name: 'Kampanya indirimi', type: 'percent', amount: -10 },
  ],
  vat_percent: 20,
  prices_include_vat: true,
};

async function publicPost(url: string, body: any, headers: Record<string, string> = {}) {
  const r = await app.inject({ method: 'POST', url, payload: body, headers });
  return { status: r.statusCode, json: r.json() as any };
}

describe('Teklif kuralları (deterministik, sürümlü)', () => {
  it('aynı girdi aynı sonucu verir; asgari alan ve yüzde kalemleri doğru', () => {
    const rules = RuleSetSchema.parse(RULES);
    const input = { items: [{ product: 'PLISE', width_cm: 50, height_cm: 60, qty: 2 }, { product: 'PLISE', width_cm: 120, height_cm: 150, qty: 1 }], extras: ['MONTAJ', 'INDIRIM'] };
    const a = calculateQuote(rules, input as any);
    const b = calculateQuote(rules, input as any);
    expect(a).toEqual(b);
    // 50×60=0.3 m² → asgari 0.5 m² × 2 = 1000 ; 1.8 m² = 1800 ; montaj 3×100=300 ; indirim %-10 (2800 üzerinden) = -280
    expect(a.lines.map((l) => l.amount)).toEqual([1000, 1800, 300, -280]);
    expect(a.total).toBe(2820);
    expect(a.vat).toBe(470);
    expect(() => calculateQuote(rules, { items: [{ product: 'YOK', qty: 1 }], extras: [] } as any)).toThrow(/ürün kodu yok/);
  });

  it('kural seti sürümlenir; teklif kullanılan sürümü saklar ve fırsata işlenir', async () => {
    const { c } = await signup(app, 'teklif@test.local', 'Teklif Marka');
    const v1 = (await c.post('/api/ws/pricing', { name: 'Perakende', rules: RULES })).json;
    expect(v1.version).toBe(1);
    const v2 = (await c.post('/api/ws/pricing', { name: 'Perakende', rules: { ...RULES, products: [{ ...RULES.products[0], unit_price: 1100 }, RULES.products[1]] } })).json;
    expect(v2.version).toBe(2);
    const list = (await c.get('/api/ws/pricing')).json;
    expect(list.filter((r: any) => r.is_active).length).toBe(1);
    const deal = (await c.post('/api/ws/deals', { title: 'Salon perdesi' })).json.id;
    const qv1 = (await c.post('/api/ws/quotes', { rule_set_id: v1.id, input: { items: [{ product: 'PLISE', width_cm: 100, height_cm: 100, qty: 1 }], extras: [] }, deal_id: deal })).json;
    expect(qv1.total).toBe(1000);
    const d = (await c.get(`/api/ws/deals/${deal}`)).json;
    expect(d.estimated_value).toBe(1000);
    expect(d.quotes[0].rule_version).toBe(1);
    expect((await c.post('/api/ws/quotes/preview', { rule_set_id: v2.id, input: { items: [{ product: 'PLISE', qty: 1 }], extras: [] } })).status).toBe(400);
  });
});

describe('13 CRM aşamaları, notlar ve takip görevleri korunur', () => {
  it('varsayılan satış hattı, aşama değişimi, kayıp nedeni, gerçekleşen satış ve izolasyon', async () => {
    const A = await signup(app, 'crm-a@test.local', 'CRM A');
    const B = await signup(app, 'crm-b@test.local', 'CRM B');
    const p = (await A.c.get('/api/ws/pipeline')).json;
    expect(p.stages.map((s: any) => s.name)).toEqual(['Yeni talep', 'İhtiyaç belirlendi', 'Teklif hazırlandı', 'Müşteri dönüşü bekleniyor', 'Kazanıldı', 'Kaybedildi']);
    const contact = (await A.c.post('/api/ws/contacts', { name: 'Ayşe Yılmaz', phone: '+905551112233', city: 'Gaziantep' })).json.id;
    const deal = (await A.c.post('/api/ws/deals', { title: 'Ölçü + montaj', contact_id: contact, category: 'olcu_montaj', estimated_value: 5000 })).json.id;
    await A.c.post(`/api/ws/deals/${deal}/notes`, { body: 'Salon ve yatak odası, beyaz kumaş' });
    await A.c.post('/api/ws/followups', { title: 'Ölçü randevusu teyit', due_at: '2026-12-02T09:00:00+03:00', deal_id: deal });
    const lost = p.stages.find((s: any) => s.kind === 'lost').id;
    const won = p.stages.find((s: any) => s.kind === 'won').id;
    expect((await A.c.patch(`/api/ws/deals/${deal}`, { stage_id: lost })).status).toBe(400);
    expect((await A.c.patch(`/api/ws/deals/${deal}`, { stage_id: won, actual_value: 4800 })).status).toBe(200);
    // Başka alan erişemez
    expect((await B.c.get(`/api/ws/deals/${deal}`)).status).toBe(404);
    expect((await B.c.get(`/api/ws/contacts/${contact}`)).status).toBe(404);
    expect((await B.c.post('/api/ws/deals', { title: 'Ele geçirme', contact_id: contact })).status).toBe(404);
    expect((await B.c.patch(`/api/ws/deals/${deal}`, { title: 'ele geçir' })).status).toBe(404);
    // Kalıcılık
    await A.c.post('/api/auth/logout');
    await A.c.post('/api/auth/login', { email: 'crm-a@test.local', password: 'GucluSifre123' });
    const d = (await A.c.get(`/api/ws/deals/${deal}`)).json;
    expect(d.stage_kind).toBe('won');
    expect(d.actual_value).toBe(4800);
    expect(d.activities.some((a: any) => a.body.includes('beyaz kumaş'))).toBe(true);
    expect(d.activities.some((a: any) => a.kind === 'stage_change')).toBe(true);
    expect(d.followups.length).toBe(1);
    const rep = (await A.c.get('/api/ws/reports')).json;
    expect(rep.revenue.crm_won.total).toBe(4800);
    expect(rep.revenue.manual_orders.total).toBeNull();
  });
});

describe('Talep alma, kişi eşleştirme, webhook tekilleştirme', () => {
  it('web formu talep oluşturur; belirsiz eşleşme otomatik birleşmez', async () => {
    const { c } = await signup(app, 'form@test.local', 'Form Marka');
    const conn = (await c.post('/api/ws/connections', { provider: 'web_form' })).json;
    const url = `/api/public/forms/${conn.public_key}`;
    expect((await publicPost(url, { name: 'Mehmet', phone: '0555 111 22 33', email: 'm@x.com', message: 'Ölçü randevusu istiyorum', utm_campaign: 'kasim_olcu' })).status).toBe(200);
    expect((await publicPost(url, { name: 'Mehmet', phone: '+905551112233', email: 'm@x.com', message: 'İkinci mesaj' })).status).toBe(200);
    expect((await publicPost(url, { name: 'M. Başka', phone: '05551112233', email: 'baska@x.com', message: 'Üçüncü' })).status).toBe(200);
    expect((await publicPost(url, { name: 'Spam', phone: '1', message: 'x', website: 'http://spam' })).status).toBe(400);
    const contacts = (await c.get('/api/ws/contacts')).json;
    expect(contacts.length).toBe(2);
    const first = contacts.find((x: any) => x.email === 'm@x.com');
    const detail = (await c.get(`/api/ws/contacts/${first.id}`)).json;
    expect(detail.conversations.length).toBe(2);
    expect(detail.match_suggestions.length).toBe(1);
    expect((await c.get('/api/ws/inbox')).json.length).toBe(3);
    // İnsan onayıyla birleştirme
    expect((await c.post(`/api/ws/match-suggestions/${detail.match_suggestions[0].id}`, { action: 'merge' })).status).toBe(200);
    expect((await c.get('/api/ws/contacts')).json.length).toBe(1);
  });

  it('10 webhook: imza doğrulanır, aynı olay ikinci kayıt oluşturmaz', async () => {
    const { c } = await signup(app, 'hook@test.local', 'Hook Marka');
    const conn = (await c.post('/api/ws/connections', { provider: 'custom_webhook' })).json;
    const body = { event_id: 'evt-1', type: 'lead', name: 'Zeynep', phone: '+905550000000', message: 'Bayilik bilgisi' };
    const sig = 'sha256=' + crypto.createHmac('sha256', conn.secret).update(JSON.stringify(body)).digest('hex');
    const url = `/api/webhooks/custom/${conn.public_key}`;
    expect((await publicPost(url, body, { 'x-rgn-signature': 'sha256=bad' })).status).toBe(401);
    expect((await publicPost(url, body, { 'x-rgn-signature': sig })).json).toEqual({ ok: true });
    expect((await publicPost(url, body, { 'x-rgn-signature': sig })).json.duplicate).toBe(true);
    expect((await c.get('/api/ws/inbox')).json.length).toBe(1);
    // Token şifreli saklanır
    const row = (await pool.query(`SELECT token_enc FROM connections WHERE public_key=$1`, [conn.public_key])).rows[0];
    expect(row.token_enc).not.toContain(conn.secret);
    // Bağlantı kaldırılınca o bağlantıdan gelen görüşmeler silinir
    const id = (await c.get('/api/ws/connections')).json.find((p: any) => p.key === 'custom_webhook').connections[0].id;
    expect((await c.del(`/api/ws/connections/${id}`)).json.deleted_conversations).toBe(1);
    expect((await c.get('/api/ws/inbox?status=all')).json.length).toBe(0);
  });

  it('11 süresi dolan bağlantı doğru tespit edilir; desteklenmeyenler öyle görünür', async () => {
    const { c, wsId } = await signup(app, 'expire@test.local', 'Expire Marka');
    await pool.query(`INSERT INTO connections(workspace_id,provider,status,external_account_id,token_expires_at) VALUES ($1,'web_form','connected','x', now() - interval '1 day')`, [wsId]);
    const list = (await c.get('/api/ws/connections')).json;
    expect(list.find((p: any) => p.key === 'web_form').status).toBe('expired');
    expect(list.find((p: any) => p.key === 'whatsapp').status).toBe('unsupported');
    expect(list.find((p: any) => p.key === 'ai_anthropic').status).toBe('not_connected'); // mock gerçek bağlantı sayılmaz
  });
});

describe('Ortak gelen kutusu', () => {
  it('YZ taslağı kaynaklı oluşur; gönderim onaylı ve tekil; atama/kapatma/yeniden açma', async () => {
    const O = await signup(app, 'inbox@test.local', 'Inbox Marka');
    const V = await signup(app, 'inbox-v@test.local');
    await O.c.post('/api/ws/members', { email: 'inbox-v@test.local', role: 'viewer' });
    await V.c.post(`/api/workspaces/${O.wsId}/activate`);
    await O.c.post('/api/ws/knowledge/text', { title: 'Montaj', text: 'Montaj süresi ölçüden sonra yaklaşık bir haftadır ve Gaziantep içinde yapılır.' });
    await drain();
    const conv = (await O.c.post('/api/ws/inbox', { name: 'Ali', phone: '+905552223344', message: 'Montaj ne kadar sürer?' })).json.id;
    expect((await V.c.post(`/api/ws/inbox/${conv}/ai-draft`)).status).toBe(403);
    await O.c.post(`/api/ws/inbox/${conv}/ai-draft`);
    await drain();
    const v = (await O.c.get(`/api/ws/inbox/${conv}`)).json;
    const draft = v.messages.find((m: any) => m.delivery_status === 'draft');
    expect(draft).toBeTruthy();
    expect(draft.citations.length).toBeGreaterThan(0);
    expect(v.can_send_via_provider).toBe(false);
    const key = crypto.randomUUID();
    const s1 = (await O.c.post(`/api/ws/inbox/${conv}/messages`, { kind: 'manual_sent', body: 'Yaklaşık bir hafta.', idempotency_key: key, draft_id: draft.id })).json;
    const s2 = (await O.c.post(`/api/ws/inbox/${conv}/messages`, { kind: 'manual_sent', body: 'Yaklaşık bir hafta.', idempotency_key: key })).json;
    expect(s2.duplicate).toBe(true);
    expect(s2.id).toBe(s1.id);
    const after = (await O.c.get(`/api/ws/inbox/${conv}`)).json;
    expect(after.messages.filter((m: any) => m.direction === 'out').length).toBe(1);
    expect(after.first_response_at).toBeTruthy();
    expect(after.messages.find((m: any) => m.direction === 'out').delivery_status).toBe('manual_sent'); // "teslim edildi" iddiası yok
    await O.c.post(`/api/ws/inbox/${conv}/messages`, { kind: 'note', body: 'Dahili not', idempotency_key: crypto.randomUUID() });
    expect((await O.c.patch(`/api/ws/inbox/${conv}`, { status: 'closed', tags: ['montaj'] })).status).toBe(200);
    expect((await O.c.get('/api/ws/inbox?status=closed')).json.length).toBe(1);
    expect((await O.c.patch(`/api/ws/inbox/${conv}`, { status: 'open' })).status).toBe(200);
    expect((await V.c.patch(`/api/ws/inbox/${conv}`, { status: 'closed' })).status).toBe(403);
  });
});

describe('Otomasyonlar', () => {
  it('tetikleyici → koşul → işlem; deneme çalıştırması yazmaz; tekil; günlük limit; tek noktadan durdurma', async () => {
    const { c } = await signup(app, 'auto@test.local', 'Auto Marka');
    const conn = (await c.post('/api/ws/connections', { provider: 'web_form' })).json;
    const auto = (
      await c.post('/api/ws/automations', {
        name: 'Gaziantep talebi → fırsat + takip',
        trigger: 'lead.created',
        conditions: [{ field: 'city', op: 'eq', value: 'Gaziantep' }],
        actions: [{ type: 'create_deal', params: {} }, { type: 'create_followup', params: { title: 'Ölçü için ara', due_in_hours: 2 } }],
        daily_limit: 2,
      })
    ).json.id;
    // Kapalıyken çalışmaz
    await publicPost(`/api/public/forms/${conn.public_key}`, { name: 'K1', phone: '+905550000001', message: 'Merhaba', city: 'Gaziantep' });
    await drain();
    expect((await c.get('/api/ws/pipeline')).json.deals.length).toBe(0);
    // Deneme çalıştırması kayıt oluşturmaz
    const dry = (await c.post(`/api/ws/automations/${auto}/test`, { payload: { city: 'Gaziantep', contact_id: '00000000-0000-0000-0000-000000000000', contact_name: 'Deneme' } })).json;
    expect(dry.status).toBe('success');
    expect(dry.detail.results[0].would).toBeTruthy();
    expect((await c.get('/api/ws/pipeline')).json.deals.length).toBe(0);
    await c.patch(`/api/ws/automations/${auto}`, { is_enabled: true });
    for (const [i, city] of [[2, 'Gaziantep'], [3, 'İstanbul'], [4, 'Gaziantep'], [5, 'Gaziantep']] as const)
      await publicPost(`/api/public/forms/${conn.public_key}`, { name: `K${i}`, phone: `+90555000000${i}`, message: 'Merhaba', city });
    await drain();
    const deals = (await c.get('/api/ws/pipeline')).json.deals;
    expect(deals.length).toBe(2); // İstanbul koşulu sağlamadı; günlük limit 2
    expect((await c.get('/api/ws/followups')).json.length).toBe(2);
    const runs = (await c.get(`/api/ws/automations/${auto}/runs`)).json;
    expect(runs.some((r: any) => r.status === 'limit')).toBe(true);
    expect(runs.some((r: any) => r.status === 'skipped')).toBe(true);
    // Aynı olay tekrar kuyruğa girse de ikinci kez çalışmaz
    const ev = runs.find((r: any) => r.status === 'success').event_key;
    await enqueue('automation', { automationId: auto, eventKey: ev, payload: { city: 'Gaziantep' } }, { key: `retry-${ev}` });
    await drain();
    expect((await c.get('/api/ws/pipeline')).json.deals.length).toBe(2);
    // Tek noktadan durdurma
    await c.patch(`/api/ws/automations/${auto}`, { daily_limit: 100 });
    await c.post('/api/ws/automations/pause', { paused: true });
    await publicPost(`/api/public/forms/${conn.public_key}`, { name: 'K6', phone: '+905550000006', message: 'Merhaba', city: 'Gaziantep' });
    await drain();
    expect((await c.get('/api/ws/pipeline')).json.deals.length).toBe(2);
  });
});

describe('12 Zamanlama saat dilimine göre çalışır', () => {
  it('yerel saat doğru UTC\'ye çevrilir; zamanı gelen içerik için sahte yayın değil hatırlatma üretilir', async () => {
    expect(zonedToUtc('2026-12-01T10:00', 'Europe/Istanbul')).toBe('2026-12-01T07:00:00.000Z');
    expect(zonedToUtc('2026-07-01T10:00', 'Europe/Berlin')).toBe('2026-07-01T08:00:00.000Z');
    expect(zonedToUtc('2026-01-15T10:00', 'Europe/Berlin')).toBe('2026-01-15T09:00:00.000Z');
    const { c } = await signup(app, 'tz@test.local', 'TZ Marka');
    const t = (await c.post('/api/ws/tasks', { agent_role: 'copywriter', goal: 'Hafta sonu gönderisi', format: 'caption' })).json.id;
    await drain();
    const id = (await c.get(`/api/ws/tasks/${t}`)).json.content_item_id;
    const s = (await c.post(`/api/ws/content/${id}/schedule`, { local: '2026-12-01T10:00', timezone: 'Europe/Istanbul' })).json;
    expect(s.scheduled_at).toBe('2026-12-01T07:00:00.000Z');
    const cal = (await c.get(`/api/ws/calendar?from=${encodeURIComponent('2026-12-01T00:00:00+03:00')}&to=${encodeURIComponent('2026-12-02T00:00:00+03:00')}`)).json;
    expect(cal.items.length).toBe(1);
    // Geçmiş tarihli planlı içerik → tarama hatırlatma bildirimi üretir, "yayımlandı" yapmaz
    await c.post(`/api/ws/content/${id}/status`, { status: 'review' });
    await c.post(`/api/ws/content/${id}/status`, { status: 'approved' });
    await c.post(`/api/ws/content/${id}/status`, { status: 'scheduled', scheduled_at: '2026-01-01T09:00:00+03:00' });
    await enqueue('scan', {}, { key: 'scan-test' });
    await drain();
    await enqueue('scan', {}, { key: 'scan-test-2' });
    await drain();
    const n = (await c.get('/api/ws/notifications')).json;
    expect(n.filter((x: any) => x.kind === 'content_due').length).toBe(1);
    expect((await c.get(`/api/ws/content/${id}`)).json.status).toBe('scheduled');
  });
});

describe('Koordinatör ve satış asistanı', () => {
  it('doğal dil talebi geçerli alt görevlere bölünür, geçersiz adım atılır; çıktılar ilgili modülde görünür', async () => {
    const { c } = await signup(app, 'koord@test.local', 'Koord Marka');
    const plan = (await c.post('/api/ws/plan', { request: 'Bu hafta yerel ölçü taleplerini artıracak içerik hazırla ve reklam taslaklarını incelememe sun' })).json.id;
    await drain();
    const t = (await c.get(`/api/ws/tasks/${plan}`)).json;
    expect(t.status).toBe('succeeded');
    expect(t.output.dropped_steps).toBe(1);
    const ch = (await c.get(`/api/ws/tasks/${plan}/children`)).json;
    expect(ch.length).toBe(2);
    expect(ch.every((x: any) => x.status === 'succeeded' && x.content_item_id)).toBe(true);
    expect((await c.get('/api/ws/content')).json.length).toBe(2);
  });

  it('satış asistanı müşteri kartında takip görevi açar', async () => {
    const { c } = await signup(app, 'satis@test.local', 'Satış Marka');
    const deal = (await c.post('/api/ws/deals', { title: 'Ofis projesi' })).json.id;
    await c.post(`/api/ws/deals/${deal}/assist`, {});
    await drain();
    const d = (await c.get(`/api/ws/deals/${deal}`)).json;
    expect(d.followups.length).toBe(1);
    expect(d.followups[0].created_by_kind).toBe('ai');
    expect(d.activities.some((a: any) => a.kind === 'ai')).toBe(true);
  });
});

describe('14 Raporlar kaynakla tutarlı, eksik veri uydurulmaz', () => {
  it('reklam verisi yokken ROAS yok; CSV iki kez içe aktarılınca çift sayılmaz; UTM eşleşmesiyle ROAS', async () => {
    const { c } = await signup(app, 'rapor@test.local', 'Rapor Marka');
    let r = (await c.get('/api/ws/reports')).json;
    expect(r.ads).toBeNull();
    expect(r.roas.value).toBeNull();
    expect(r.gaps.some((g: string) => g.includes('Reklam verisi yok'))).toBe(true);
    const today = new Date().toISOString().slice(0, 10);
    const csv = `date;campaign;spend;impressions;clicks;leads;conversions;currency;platform\n${today};kasim_olcu;500;10000;300;10;4;TRY;meta\n${today};marka;200;5000;100;2;0;TRY;meta\nkötü;satır;;;;;;;`;
    const up = multipart({}, { name: 'ads.csv', content: csv, type: 'text/csv' });
    const i1 = (await c.req('POST', '/api/ws/ads/import', up.body, up.headers)).json;
    expect(i1).toMatchObject({ inserted: 2, updated: 0 });
    expect(i1.errors.length).toBe(1);
    const i2 = (await c.req('POST', '/api/ws/ads/import', up.body, up.headers)).json;
    expect(i2).toMatchObject({ inserted: 0, updated: 2 });
    r = (await c.get('/api/ws/reports')).json;
    expect(r.ads.spend).toBe(700);
    expect(r.roas.value).toBeNull();
    expect(r.revenue.platform_conversions.value).toBe(4);
    const ads = (await c.get('/api/ws/ads')).json;
    expect(ads.winner).toBeNull();
    expect(ads.rows[0].verdict).toMatch(/Yetersiz veri/);
    // CRM'de kazanılmış, UTM'li fırsat → ROAS
    const p = (await c.get('/api/ws/pipeline')).json;
    const deal = (await c.post('/api/ws/deals', { title: 'Reklamdan gelen', utm: { utm_campaign: 'kasim_olcu' } })).json.id;
    await c.patch(`/api/ws/deals/${deal}`, { stage_id: p.stages.find((s: any) => s.kind === 'won').id, actual_value: 3500 });
    r = (await c.get('/api/ws/reports')).json;
    expect(r.roas.value).toBe(5); // 3500 / 700
    expect(r.roas.method).toMatch(/Son temas/);
  });
});

describe('API anahtarı ve MCP aynı yetki kurallarını uygular', () => {
  it('anahtar alanla ve rolle sınırlı; iptal edilince çalışmaz; MCP araçları', async () => {
    const O = await signup(app, 'api@test.local', 'API Marka');
    const X = await signup(app, 'api-x@test.local', 'Başka Marka');
    const key = (await O.c.post('/api/ws/api-keys', { name: 'Claude' })).json.key;
    const xr = await X.c.post('/api/ws/api-keys', { name: 'X anahtarı' });
    const xkey = xr.json.key;
    const call = (k: string, method: string, url: string, payload?: any) => app.inject({ method: method as any, url, payload, headers: { authorization: `Bearer ${k}` } });
    const r = await call(key, 'POST', '/api/v1/tasks', { agent_role: 'copywriter', goal: 'API ile açıklama yaz', format: 'caption' });
    expect(r.statusCode).toBe(200);
    const tid = r.json().id;
    await drain();
    expect((await call(key, 'GET', `/api/v1/tasks/${tid}`)).json().status).toBe('succeeded');
    expect((await call(xkey, 'GET', `/api/v1/tasks/${tid}`)).statusCode).toBe(404);
    // MCP
    const mcp = (k: string, body: any) => call(k, 'POST', '/mcp', body);
    expect((await mcp(key, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).json().result.serverInfo.name).toBeTruthy();
    expect((await mcp(key, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json().result.tools.length).toBe(4);
    const created = (await mcp(key, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_task', arguments: { agent_role: 'content_manager', goal: 'MCP ile fikir listesi', format: 'idea_list' } } })).json();
    expect(created.result.isError).toBeFalsy();
    const other = (await mcp(xkey, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_task', arguments: { id: tid } } })).json();
    expect(other.result.isError).toBe(true);
    // Görüntüleyici anahtarı görev açamaz
    const V = await signup(app, 'api-v@test.local');
    await O.c.post('/api/ws/members', { email: 'api-v@test.local', role: 'admin' });
    await V.c.post(`/api/workspaces/${O.wsId}/activate`);
    const vkey = (await V.c.post('/api/ws/api-keys', { name: 'V anahtarı' })).json.key;
    await O.c.post('/api/ws/members', { email: 'api-v@test.local', role: 'viewer' });
    expect((await call(vkey, 'POST', '/api/v1/tasks', { agent_role: 'copywriter', goal: 'izinsiz deneme', format: 'caption' })).statusCode).toBe(403);
    const viaMcp = (await mcp(vkey, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'create_task', arguments: { agent_role: 'copywriter', goal: 'izinsiz deneme', format: 'caption' } } })).json();
    expect(viaMcp.result.isError).toBe(true);
    // İptal
    const kid = (await O.c.get('/api/ws/api-keys')).json.find((k: any) => k.name === 'Claude').id;
    await O.c.del(`/api/ws/api-keys/${kid}`);
    expect((await call(key, 'GET', '/api/v1/content')).statusCode).toBe(401);
    const log = (await pool.query(`SELECT count(*)::int n FROM audit_events WHERE action='task.create' AND meta->>'via'='api_key'`)).rows[0].n;
    expect(log).toBeGreaterThan(0);
  });
});

describe('Davet, veri silme, tanıtım sitesi uçları', () => {
  it('davet yalnızca davet edilen e-postayla kabul edilir', async () => {
    const O = await signup(app, 'davet-o@test.local', 'Davet Marka');
    const inv = (await O.c.post('/api/ws/invitations', { email: 'davetli@test.local', role: 'editor' })).json;
    expect(inv.email_status).toBe('no_provider');
    const token = new URL(inv.link.replace('#/', '')).searchParams.get('token');
    const W = await signup(app, 'yanlis@test.local');
    expect((await W.c.post('/api/invitations/accept', { token })).status).toBe(403);
    const D = await signup(app, 'davetli@test.local');
    expect((await D.c.post('/api/invitations/accept', { token })).status).toBe(200);
    expect((await D.c.get('/api/auth/me')).json.role).toBe('editor');
    expect((await D.c.post('/api/invitations/accept', { token })).status).toBe(400);
  });

  it('çalışma alanı silme marka adı onayı ister; demo formu kaydedilir', async () => {
    const { c, wsId } = await signup(app, 'sil@test.local', 'Silinecek Marka');
    expect((await c.req('DELETE', '/api/ws', { confirm_name: 'yanlış' })).status).toBe(400);
    expect((await c.req('DELETE', '/api/ws', { confirm_name: 'Silinecek Marka' })).status).toBe(200);
    expect((await pool.query('SELECT 1 FROM workspaces WHERE id=$1', [wsId])).rowCount).toBe(0);
    expect((await publicPost('/api/public/demo', { name: 'Ajans', email: 'ajans@x.com', message: 'Demo' })).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/public/legal' })).json().privacy).toMatch(/taslak/);
  });
});

describe('Kapalı kayıt ve tanıtım sitesi kapalı modu', () => {
  it('davetsiz kayıt reddedilir; davetle kayıt olunur ve ekibe katılınır', async () => {
    const { config } = await import('../server/config.js');
    const O = await signup(app, 'kapali-o@test.local', 'Kapalı Marka');
    config.registrationOpen = false;
    try {
      const x = new Client(app);
      expect((await x.post('/api/auth/register', { name: 'Yabancı', email: 'yabanci@test.local', password: 'GucluSifre123' })).status).toBe(403);
      const inv = (await O.c.post('/api/ws/invitations', { email: 'ekip@test.local', role: 'agent' })).json;
      const token = new URL(inv.link.replace('#/', '')).searchParams.get('token');
      expect((await x.post('/api/auth/register', { name: 'Yanlış', email: 'baska@test.local', password: 'GucluSifre123', invite_token: token })).status).toBe(403);
      const e = new Client(app);
      expect((await e.post('/api/auth/register', { name: 'Ekip Üyesi', email: 'ekip@test.local', password: 'GucluSifre123', invite_token: token })).status).toBe(200);
      expect((await e.post('/api/invitations/accept', { token })).status).toBe(200);
      expect((await e.get('/api/auth/me')).json.role).toBe('agent');
      expect((await app.inject({ method: 'GET', url: '/api/public/config' })).json().registrationOpen).toBe(false);
    } finally {
      config.registrationOpen = true;
    }
  });
});
