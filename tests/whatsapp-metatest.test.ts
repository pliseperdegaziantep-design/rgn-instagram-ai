// Meta inceleme (App Review) test mesajı: yalnız Meta test numarasından, yalnız WA_TEST_TO'ya, yalnız hello_world.
// Gerçek hat (yalnız oku) bu uçla hiçbir şekilde gönderim yapamaz.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { freshApp, signup, Client, pool, App } from './helpers.js';
import { encrypt } from '../server/http.js';

let app: App;
let c: Client;
let ws: string;
const REAL_PNID = '106540352242922';
const TEST_PNID = '777000111222333';
const TEST_TO = '905300000001';
const TOKEN = 'EAAtest' + 'x'.repeat(40);
const URL_ = '/api/ws/whatsapp/test-send';

function setEnv(phoneId = TEST_PNID) {
  process.env.WA_TEST_PHONE_NUMBER_ID = phoneId;
  process.env.WA_TEST_TOKEN = TOKEN;
  process.env.WA_TEST_TO = TEST_TO;
}
function clearEnv() {
  delete process.env.WA_TEST_PHONE_NUMBER_ID;
  delete process.env.WA_TEST_TOKEN;
  delete process.env.WA_TEST_TO;
}
function okFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ messaging_product: 'whatsapp', contacts: [{ wa_id: TEST_TO }], messages: [{ id: 'wamid.TEST123' }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
}

beforeAll(async () => {
  clearEnv();
  app = await freshApp();
  const s = await signup(app, 'metatest@test.local', 'Plise Perde Gaziantep');
  c = s.c; ws = s.wsId!;
  // Gerçek (yalnız oku) hat: numara kimliği hem dış kimlikte hem şifreli kimlik bilgisinde
  const creds = { mode: 'meta', phone_number_id: REAL_PNID, token: 'y'.repeat(40), coexist: true };
  await pool.query(`INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id,token_enc,public_key,config) VALUES ($1,'whatsapp','connected','WhatsApp',$2,$3,'wa-meta-test-key-123456','{"learn_only":true,"auto_reply":false}')`, [ws, REAL_PNID, encrypt(JSON.stringify(creds))]);
});
afterEach(() => { vi.restoreAllMocks(); clearEnv(); });
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Meta inceleme test mesajı', () => {
  it('ortam değişkenleri yoksa kapalı: GET enabled=false, POST 404, fetch yok', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const g = await c.get(URL_);
    expect(g.status).toBe(200);
    expect(g.json).toEqual({ enabled: false, to_masked: null });
    expect((await c.post(URL_, {})).status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  });

  it('eksik değişkenle de kapalı (yalnız iki tanesi var)', async () => {
    process.env.WA_TEST_PHONE_NUMBER_ID = TEST_PNID;
    process.env.WA_TEST_TOKEN = TOKEN;
    expect((await c.get(URL_)).json.enabled).toBe(false);
    expect((await c.post(URL_, {})).status).toBe(404);
  });

  it('GET açıkken alıcıyı maskeli verir', async () => {
    setEnv();
    const g = await c.get(URL_);
    expect(g.json.enabled).toBe(true);
    expect(g.json.to_masked).toContain('0001');
    expect(g.json.to_masked).not.toContain(TEST_TO);
  });

  it('test numara kimliği bağlı gerçek hattınkiyle aynıysa reddedilir, fetch çağrılmaz', async () => {
    setEnv(REAL_PNID);
    const spy = vi.spyOn(globalThis, 'fetch');
    const r = await c.post(URL_, {});
    expect(r.status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
  });

  it('şifreli kimlik bilgisindeki numara kimliğiyle çakışma da reddedilir', async () => {
    const other = '555000111222333';
    await pool.query(`INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id,token_enc,public_key,config) VALUES ($1,'whatsapp','connected','WhatsApp 2','waba-ext-1',$2,'wa-meta-test-key-654321','{"learn_only":true}')`, [ws, encrypt(JSON.stringify({ mode: 'meta', phone_number_id: other, token: 'z'.repeat(40) }))]);
    setEnv(other);
    const spy = vi.spyOn(globalThis, 'fetch');
    expect((await c.post(URL_, {})).status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    await pool.query(`DELETE FROM connections WHERE external_account_id='waba-ext-1'`);
  });

  it('alıcı ya da şablon parametresi kabul edilmez', async () => {
    setEnv();
    const spy = vi.spyOn(globalThis, 'fetch');
    expect((await c.post(URL_, { to: '905321234567' })).status).toBe(400);
    expect((await c.post(URL_, { template: 'promo' })).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('yalnız hello_world, yalnız WA_TEST_TO, yalnız test numarasının ucuna; denetim kaydı yazılır', async () => {
    await pool.query(`DELETE FROM audit_events WHERE action='whatsapp.test_send'`);
    setEnv();
    const spy = okFetch();
    const r = await c.post(URL_, {});
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.message_id).toBe('wamid.TEST123');
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toMatch(new RegExp(`/${TEST_PNID}/messages$`));
    expect(String(url)).not.toContain(REAL_PNID);
    expect((init.headers as any).authorization).toBe(`Bearer ${TOKEN}`);
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ messaging_product: 'whatsapp', to: TEST_TO, type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } });
    const a = await pool.query(`SELECT meta, target_id FROM audit_events WHERE action='whatsapp.test_send' ORDER BY created_at DESC LIMIT 1`);
    expect(a.rows[0].target_id).toBe('wamid.TEST123');
    expect(a.rows[0].meta.ok).toBe(true);
  });

  it('saatte en çok 5 deneme', async () => {
    await pool.query(`DELETE FROM audit_events WHERE action='whatsapp.test_send'`);
    setEnv();
    const spy = okFetch();
    for (let i = 0; i < 5; i++) expect((await c.post(URL_, {})).status).toBe(200);
    const r = await c.post(URL_, {});
    expect(r.status).toBe(429);
    expect(spy).toHaveBeenCalledTimes(5);
  });

  it('gerçek hattın yalnız oku kipi değişmez: müşteriye yanıt uçları hâlâ kapalı', async () => {
    const { isLearnOnly } = await import('../server/whatsapp.js');
    const row = (await pool.query(`SELECT * FROM connections WHERE provider='whatsapp' AND external_account_id=$1`, [REAL_PNID])).rows[0];
    expect(isLearnOnly(row)).toBe(true);
  });
});
