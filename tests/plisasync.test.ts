// Plisa V2 (site içi sohbet) -> Site botu gelen kutusu aktarımı: imza, idempotent yazım, maskeleme, ayar yokken kapalı,
// gelen kutusunda görünme (Plisa V2 rozeti/filtre), site talebi varsa ikinci talep yok, site köprüsü geri göndermez.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { freshApp, signup, pool, App, Client } from './helpers.js';
import { syncSign, verifySyncSignature, redactSyncText, plisaSyncConfig, handlePlisaSync } from '../server/plisasync.js';
import { sweepSiteLeads } from '../server/sitelead.js';

const SECRET = 'plisa-sync-secret-0123456789abcdef0123';
const LEAD_SECRET = 'test-secret-0123456789abcdef0123456789';
let app: App;
let owner: Client;
let wsId: string;

const ts = () => String(Math.floor(Date.now() / 1000));
async function send(body: any, o: { secret?: string; t?: string; raw?: string } = {}) {
  const raw = o.raw ?? JSON.stringify(body);
  const t = o.t ?? ts();
  return app.inject({ method: 'POST', url: '/api/public/site-chat/sync', payload: raw, headers: { 'content-type': 'application/json', 'x-rgn-timestamp': t, 'x-rgn-signature': syncSign(o.secret ?? SECRET, t, raw) } });
}
const sid = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const msg = (n: number, role: 'user' | 'assistant', text: string) => ({ id: `${sid.slice(0, 12)}-${n}`, role, text, at: new Date(Date.now() - (10 - n) * 1000).toISOString() });

beforeAll(async () => {
  app = await freshApp();
  const s = await signup(app, 'plisa@test.local', 'Plise Perde Gaziantep');
  owner = s.c;
  wsId = s.wsId!;
});
afterAll(async () => { await app.close(); await pool.end(); });
afterEach(() => { delete process.env.SITE_CHAT_SYNC_SECRET; delete process.env.SITE_LEAD_WORKSPACE; delete process.env.SITE_LEAD_SECRET; });
const on = () => { process.env.SITE_CHAT_SYNC_SECRET = SECRET; process.env.SITE_LEAD_WORKSPACE = wsId; };

describe('plisa aktarımı: saf yardımcılar', () => {
  it('imza: doğru, yanlış sır, eski zaman, bozuk başlık', () => {
    const raw = '{"a":1}';
    const t = '1765800000';
    expect(verifySyncSignature(SECRET, t, syncSign(SECRET, t, raw), raw, 1765800000)).toBeNull();
    expect(verifySyncSignature(SECRET, t, syncSign('baska-bir-sir-0123456789abcdef012345', t, raw), raw, 1765800000)).toBe('imza');
    expect(verifySyncSignature(SECRET, t, syncSign(SECRET, t, raw), raw + ' ', 1765800000)).toBe('imza');
    expect(verifySyncSignature(SECRET, t, syncSign(SECRET, t, raw), raw, 1765800000 + 301)).toBe('zaman');
    expect(verifySyncSignature(SECRET, undefined, 'sha256=00', raw)).toBe('zaman');
    expect(verifySyncSignature(SECRET, t, 'md5=abc', raw, 1765800000)).toBe('imza');
  });
  it('maskeleme: kart, TC, IBAN, telefon, e-posta; ölçüler korunur', () => {
    const r = redactSyncText('kart 4111 1111 1111 1111 tc 12345678901 iban TR33 0006 1005 1978 6457 8413 26 tel 0532 111 22 33 a@b.com 120x200 cm 3 adet');
    expect(r).not.toMatch(/4111|12345678901|TR33|532|a@b\.com/);
    expect(r).toContain('[kart]');
    expect(r).toContain('[kimlik_no]');
    expect(r).toContain('[iban]');
    expect(r).toContain('120x200 cm 3 adet');
  });
  it('ayar yoksa kapalı (yazım yok)', async () => {
    expect(plisaSyncConfig({})).toBeNull();
    expect(plisaSyncConfig({ SITE_CHAT_SYNC_SECRET: 'kisa', SITE_LEAD_WORKSPACE: '00000000-0000-0000-0000-000000000000' })).toBeNull();
    expect(plisaSyncConfig({ SITE_CHAT_SYNC_SECRET: SECRET })).toBeNull();
    const r = await handlePlisaSync('{}', {}, null);
    expect(r.status).toBe(503);
  });
});

describe('plisa aktarımı: uç ve gelen kutusu', () => {
  it('ayar yoksa 503; imza yanlışsa 401; bozuk yük 422', async () => {
    const body = { conversation_id: sid, messages: [msg(1, 'user', 'merhaba')] };
    expect((await send(body)).statusCode).toBe(503);
    on();
    expect((await send(body, { secret: 'yanlis-sir-0123456789abcdef0123456789ab' })).statusCode).toBe(401);
    expect((await send(body, { t: String(Math.floor(Date.now() / 1000) - 900) })).statusCode).toBe(401);
    expect((await send({ conversation_id: 'x', messages: [] })).statusCode).toBe(422);
    expect((await pool.query(`SELECT count(*)::int n FROM chat_sessions`)).rows[0].n).toBe(0);
  });

  it('tekil (idempotent) yazım: aynı mesaj iki kez gelse bir kez yazılır; yeni mesajlar eklenir; metin maskelenir', async () => {
    on();
    const first = { conversation_id: sid, page_url: 'https://pliseperdegaziantep.com/urun/nova', locale: 'tr', started_at: new Date(Date.now() - 60_000).toISOString(),
      messages: [msg(1, 'user', 'Nova fiyatı ne kadar? İstanbuldayım 120x200, kartım 4111 1111 1111 1111'), msg(2, 'assistant', 'Nova için toplam 2.450 TL. Teklif no PPG-T-20261215-AB12.')] };
    const r1 = await send(first);
    expect(r1.statusCode, r1.body).toBe(200);
    expect(r1.json()).toMatchObject({ ok: true, created: true, added: 2, skipped: 0 });
    const r2 = await send(first);
    expect(r2.json()).toMatchObject({ ok: true, created: false, added: 0, skipped: 2 });
    const r3 = await send({ conversation_id: sid, messages: [msg(2, 'assistant', 'Nova için toplam 2.450 TL.'), msg(3, 'user', 'teşekkürler, ustayla görüşmek istiyorum'), msg(4, 'assistant', 'WhatsApp hattımıza aktarıyorum.')], handoff: true, quote_no: 'PPG-T-20261215-AB12' });
    expect(r3.json()).toMatchObject({ added: 2, skipped: 1 });
    const row = (await pool.query(`SELECT * FROM chat_sessions WHERE external_id=$1`, [sid])).rows[0];
    expect(row).toMatchObject({ source: 'plisa_v2', msg_count: 2, handoff: true, site_quote_no: 'PPG-T-20261215-AB12', contact_id: null, page_url: 'https://pliseperdegaziantep.com/urun/nova' });
    expect(row.messages.map((m: any) => m.role)).toEqual(['user', 'bot', 'user', 'bot']);
    expect(JSON.stringify(row.messages)).not.toMatch(/4111/);
    expect(row.token_hash.startsWith('plisa_v2:')).toBe(true);
  });

  it('gelen kutusu: eski widget sohbetleriyle birlikte listelenir, Plisa V2 rozeti/filtre, çıkarım ve devir', async () => {
    await owner.get('/api/ws/site-chat');
    const wid = (await pool.query(`SELECT id FROM chat_widgets WHERE workspace_id=$1`, [wsId])).rows[0].id;
    await pool.query(`INSERT INTO chat_sessions(workspace_id,widget_id,token_hash,messages,msg_count) VALUES ($1,$2,'eski1',$3,1)`, [wsId, wid, JSON.stringify([{ role: 'user', text: 'merhaba' }])]);
    const all = (await owner.get('/api/ws/site-chat/sessions?period=30d')).json;
    expect(all.total).toBe(2);
    expect(all.summary.plisa).toBe(1);
    const p = all.sessions.find((x: any) => x.source === 'plisa_v2');
    expect(p).toBeTruthy();
    expect(all.sessions.find((x: any) => x.source === 'rgn_widget')).toBeTruthy();
    expect(p.insights).toMatchObject({ city: 'İstanbul', products: ['Nova'], price_given: true, page_kind: 'urun' });
    expect(p.outcome).toBe('devir');
    expect(p.quote_no).toBe('PPG-T-20261215-AB12');
    const only = (await owner.get('/api/ws/site-chat/sessions?period=30d&source=plisa_v2')).json;
    expect(only.sessions.map((x: any) => x.id)).toEqual([p.id]);
    expect((await owner.get('/api/ws/site-chat/sessions?period=30d&source=rgn_widget')).json.total).toBe(1);
    expect((await owner.get('/api/ws/site-chat/sessions?period=30d&filter=handoff')).json.sessions.map((x: any) => x.id)).toEqual([p.id]);
    expect((await owner.get('/api/ws/site-chat/sessions?period=30d&q=ustayla')).json.sessions.map((x: any) => x.id)).toEqual([p.id]);
    const d = (await owner.get(`/api/ws/site-chat/sessions/${p.id}`)).json;
    expect(d.messages).toHaveLength(4);
    expect(d.phone).toBeNull();
    // telefon yok -> talep oluşturulamaz
    expect((await owner.post(`/api/ws/site-chat/sessions/${p.id}/lead`, {})).status).toBe(400);
  });

  it('site talebi (lead_id + formdaki telefon): kişi kaydı, "Talep oluştu", ikinci talep yok, köprü geri göndermez', async () => {
    on();
    const sid2 = 'ffeeddccbbaa99887766554433221100';
    // telefon talep olmadan gelirse kabul edilmez
    await send({ conversation_id: sid2, messages: [{ id: 'ffeeddccbbaa-1', role: 'user', text: 'Şahinbey keşif istiyorum', at: new Date().toISOString() }], phone: '05321112233' });
    let row = (await pool.query(`SELECT * FROM chat_sessions WHERE external_id=$1`, [sid2])).rows[0];
    expect(row.contact_id).toBeNull();
    const r = await send({ conversation_id: sid2, messages: [], lead_id: 'PPG-L-1234', phone: '0532 111 22 33' });
    expect(r.json()).toMatchObject({ ok: true, contact: true });
    // tekrar: ikinci kişi/görüşme yok
    expect((await send({ conversation_id: sid2, messages: [], lead_id: 'PPG-L-1234', phone: '0532 111 22 33' })).json().contact).toBe(false);
    row = (await pool.query(`SELECT * FROM chat_sessions WHERE external_id=$1`, [sid2])).rows[0];
    expect(row.site_lead_ref).toBe('PPG-L-1234');
    expect((await pool.query(`SELECT phone FROM contacts WHERE id=$1`, [row.contact_id])).rows[0].phone).toBe('+905321112233');
    expect((await pool.query(`SELECT count(*)::int n FROM conversations WHERE workspace_id=$1`, [wsId])).rows[0].n).toBe(1);

    const d = (await owner.get(`/api/ws/site-chat/sessions/${row.id}`)).json;
    expect(d.outcome).toBe('talep');
    expect(d.lead).toMatchObject({ ref: 'PPG-L-1234', by_site: true });
    expect(d.phone).toBe('905321112233');
    process.env.SITE_LEAD_SECRET = LEAD_SECRET;
    process.env.SITE_LEAD_WORKSPACE = wsId;
    const again = await owner.post(`/api/ws/site-chat/sessions/${row.id}/lead`, {});
    expect(again.status).toBe(200);
    expect(again.json.already).toBe(true);
    expect((await pool.query(`SELECT count(*)::int n FROM site_leads`)).rows[0].n).toBe(0);
    // köprü taraması bu görüşmeyi siteye göndermez (talep zaten sitede)
    await sweepSiteLeads();
    expect((await pool.query(`SELECT count(*)::int n FROM site_leads`)).rows[0].n).toBe(0);
    const leads = (await owner.get('/api/ws/site-chat/sessions?period=30d&filter=lead')).json;
    expect(leads.sessions.map((x: any) => x.id)).toEqual([row.id]);
    expect(leads.summary.leads).toBe(1);
  });

  it('Plisa sohbetleri RGN widget günlük mesaj sınırına sayılmaz', async () => {
    const wid = (await pool.query(`SELECT id FROM chat_widgets WHERE workspace_id=$1`, [wsId])).rows[0].id;
    const n = (await pool.query(`SELECT coalesce(sum(msg_count),0)::int n FROM chat_sessions WHERE widget_id=$1 AND source='rgn_widget' AND updated_at >= date_trunc('day', now())`, [wid])).rows[0].n;
    expect(n).toBe(1);
  });
});
