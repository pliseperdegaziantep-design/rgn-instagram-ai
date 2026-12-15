// Site satış botu: izinli alan adı, oturum, ön ödeme engeli, rızalı iletişim, gelen kutusu, yalıtım. (Sahte YZ)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, pool, App, Client } from './helpers.js';

let app: App;
let owner: Client;
let wsId: string;
let key: string;
const SITE = 'https://pliseperdegaziantep.com';
const pub = (method: 'GET' | 'POST', path: string, payload?: any, origin = SITE) =>
  app.inject({ method, url: `/api/public/chat/${key}${path}`, headers: { origin, 'content-type': 'application/json' }, payload: payload ? JSON.stringify(payload) : undefined });

beforeAll(async () => {
  app = await freshApp();
  const s = await signup(app, 'bot@test.local', 'Plise Perde Gaziantep');
  owner = s.c;
  wsId = s.wsId!;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Site satış botu', () => {
  it('kapalıyken çalışmaz; ayarlarla açılır, www varyantı da izinli olur', async () => {
    key = (await owner.get('/api/ws/site-chat')).json.public_key;
    expect((await pub('GET', '/config')).statusCode).toBe(404);
    const r = await owner.put('/api/ws/site-chat', { enabled: true, allowed_origins: ['pliseperdegaziantep.com'], bot_name: 'Plise asistanı', welcome: 'Merhaba!', whatsapp: '905000000000', privacy_url: '', color: '#1f6feb', daily_message_cap: 100 });
    expect(r.status).toBe(200);
    expect(r.json.allowed_origins).toEqual(expect.arrayContaining([SITE, 'https://www.pliseperdegaziantep.com']));
    expect(r.json.embed).toContain(key);
    const c = await pub('GET', '/config');
    expect(c.statusCode).toBe(200);
    expect(c.headers['access-control-allow-origin']).toBe(SITE);
    expect(c.json().brand).toBe('Plise Perde Gaziantep');
  });

  it('izinli olmayan siteden çağrı reddedilir', async () => {
    expect((await pub('GET', '/config', undefined, 'https://kotu-site.com')).statusCode).toBe(403);
    expect((await pub('POST', '/message', { text: 'merhaba' }, 'https://kotu-site.com')).statusCode).toBe(403);
  });

  it('sohbet oturumu açılır, geçmiş saklanır; satın alma sinyalinde form istenir', async () => {
    const a = await pub('POST', '/message', { text: 'Merhaba' });
    expect(a.statusCode).toBe(200);
    const token = a.json().token;
    const b = await pub('POST', '/message', { token, text: 'Fiyat teklifi almak istiyorum' });
    expect(b.json().token).toBe(token);
    expect(b.json().ask_contact).toBe(true);
    const s = (await pool.query(`SELECT msg_count, messages FROM chat_sessions WHERE workspace_id=$1`, [wsId])).rows[0];
    expect(s.msg_count).toBe(2);
    expect(s.messages).toHaveLength(4);
  });

  it('model ön ödeme/IBAN isterse yanıt engellenir', async () => {
    const r = await pub('POST', '/message', { text: 'iban verir misin' });
    expect(r.json().reply).not.toMatch(/IBAN|TR00/);
    expect(r.json().handoff).toBe(true);
    expect(r.json().whatsapp_url).toBe('https://wa.me/905000000000');
  });

  it('onay kutusu olmadan iletişim kaydedilmez; onayla kişi + gelen kutusu konuşması oluşur', async () => {
    const t = (await pub('POST', '/message', { text: 'Ölçü randevusu' })).json().token;
    expect((await pub('POST', '/lead', { token: t, name: 'Ayşe', phone: '0532 111 22 33', city: 'Gaziantep' })).statusCode).toBe(400);
    expect((await pub('POST', '/lead', { token: t, name: 'Ayşe', phone: '12345', city: 'Gaziantep', consent: true })).statusCode).toBe(400);
    const ok = await pub('POST', '/lead', { token: t, name: 'Ayşe', phone: '0532 111 22 33', city: 'Gaziantep', district: 'Şahinbey', consent: true });
    expect(ok.statusCode).toBe(200);
    const s = (await pool.query(`SELECT consent_at, conversation_id FROM chat_sessions WHERE workspace_id=$1 AND contact_id IS NOT NULL`, [wsId])).rows[0];
    expect(s.consent_at).toBeTruthy();
    const conv = (await pool.query(`SELECT channel, needs_human, tags FROM conversations WHERE id=$1`, [s.conversation_id])).rows[0];
    expect(conv.channel).toBe('site_chat');
    expect(conv.needs_human).toBe(true);
    expect(conv.tags).toContain('olcu_montaj');
    const msg = (await pool.query(`SELECT body FROM messages WHERE conversation_id=$1`, [s.conversation_id])).rows[0].body;
    expect(msg).toContain('Ölçü randevusu');
    const contact = (await pool.query(`SELECT phone FROM contacts WHERE workspace_id=$1 AND name='Ayşe'`, [wsId])).rows[0];
    expect(contact.phone).toBe('+905321112233');
    // sonraki mesajlar gelen kutusuna da düşer
    await pub('POST', '/message', { token: t, text: 'Yarın müsaitim' });
    const n = (await pool.query(`SELECT count(*)::int n FROM messages WHERE conversation_id=$1`, [s.conversation_id])).rows[0].n;
    expect(n).toBe(3);
  });

  it('sahte belirteçle başkasının oturumu sürdürülemez; çok uzun mesaj reddedilir', async () => {
    const r = await pub('POST', '/message', { token: 'x'.repeat(40), text: 'merhaba' });
    expect(r.json().token).not.toBe('x'.repeat(40));
    expect((await pub('POST', '/message', { text: 'a'.repeat(900) })).statusCode).toBe(400);
  });

  it('günlük sınır dolunca YZ çağrılmaz, yönlendirme yapılır', async () => {
    await owner.put('/api/ws/site-chat', { enabled: true, allowed_origins: ['pliseperdegaziantep.com'], bot_name: 'Plise asistanı', welcome: 'Merhaba!', whatsapp: '905000000000', privacy_url: '', color: '#1f6feb', daily_message_cap: 10 });
    await pool.query(`UPDATE chat_sessions SET msg_count=50 WHERE workspace_id=$1 AND contact_id IS NULL AND msg_count < 50 AND id = (SELECT id FROM chat_sessions WHERE workspace_id=$1 ORDER BY created_at LIMIT 1)`, [wsId]);
    const before = (await pool.query(`SELECT count(*)::int n FROM usage_events WHERE workspace_id=$1`, [wsId])).rows[0].n;
    const r = await pub('POST', '/message', { text: 'merhaba' });
    expect(r.json().handoff).toBe(true);
    const after = (await pool.query(`SELECT count(*)::int n FROM usage_events WHERE workspace_id=$1`, [wsId])).rows[0].n;
    expect(after).toBe(before);
  });

  it('başka marka bu markanın bot sohbetlerini göremez; widget betiği sunulur', async () => {
    const o = await signup(app, 'bot-other@test.local', 'Başka');
    expect((await o.c.get('/api/ws/site-chat/sessions')).json.sessions).toEqual([]);
    expect((await o.c.get('/api/ws/site-chat')).json.public_key).not.toBe(key);
    const js = await app.inject({ method: 'GET', url: '/widget/chat.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.body).not.toContain('innerHTML');
  });
});

describe('Bot yanıt uzunluğu', () => {
  it('uzun yanıt ilk cümlelerle kısaltılır, sondaki soru korunur', async () => {
    const { shorten } = await import('../server/salesbot.js');
    const long = 'Nova serisi 485 TL/m². Nano Clean 545 TL/m². Nano Insulation 645 TL/m². Nano Pro 845 TL/m². Honeycomb 1000 TL/m². Kesin tutar ölçüye göre çıkar ve montaj tipine göre değişir, ayrıca kumaş serisi de etkiler. Pencere mi, cam balkon mu?';
    const r = shorten(long);
    expect(r.length).toBeLessThanOrEqual(320);
    expect(r.startsWith('Nova serisi 485 TL/m².')).toBe(true);
    expect(r.endsWith('Pencere mi, cam balkon mu?')).toBe(true);
    expect(shorten('Kısa yanıt.')).toBe('Kısa yanıt.');
  });
});

describe('Müşteri bilgisi ve fiyat hesabı', () => {
  it('telefon numaraları tek biçime çevrilir', async () => {
    const { normalizePhone } = await import('../server/modules.js');
    expect(normalizePhone('5321112233')).toBe('+905321112233');
    expect(normalizePhone('0532 111 22 33')).toBe('+905321112233');
    expect(normalizePhone('90 532 111 2233')).toBe('+905321112233');
    expect(normalizePhone('+49 151 2345678')).toBe('+491512345678');
  });
  it('sohbete yazılan numara gelen kutusuna müşteri bilgisiyle düşer', async () => {
    const r = await pub('POST', '/message', { text: 'Adım Mehmet Yılmaz, numaram 0533 222 33 44 arayın' });
    expect(r.statusCode).toBe(200);
    expect(r.json().reply).toContain('numaranızı aldık');
    const c = (await pool.query(`SELECT c.name, c.phone, v.needs_human, m.body FROM chat_sessions s JOIN contacts c ON c.id=s.contact_id JOIN conversations v ON v.id=s.conversation_id JOIN messages m ON m.conversation_id=v.id WHERE s.workspace_id=$1 AND c.phone='+905332223344'`, [wsId])).rows[0];
    expect(c.name).toBe('Mehmet Yılmaz');
    expect(c.needs_human).toBe(true);
    expect(c.body).toContain('Telefon: +905332223344');
  });
  it('fiyat sitenin sipariş paneliyle aynı formülle hesaplanır', async () => {
    const { computeQuote } = await import('../server/salesbot.js');
    const pr: any = { prices: { NOVA: { demonte: 485, montajli: 580 }, __MONTAJ_YAPISTIRMA__: { demonte: 65, montajli: 65 } }, settings: { minBillableArea: 1, slimExtraPerItem: 60, freeShippingThreshold: 3000, shippingFee: 200, minWidthCm: 20, maxWidthCm: 300, minHeightCm: 20, maxHeightCm: 400 }, at: 0 };
    // 95x142 → 100x150 = 1,5 m² × 485 = 727,5 + 200 kargo
    expect(computeQuote(pr, { series: 'Nova', width_cm: 95, height_cm: 142, qty: 1, service: 'demonte', mount: null, kasa: 'kalin' })).toMatchObject({ totalM2: 1.5, rawTotal: 727.5, serviceFee: 100, grandTotal: 827.5, freeShipping: false });
    // küçük ölçü en az 1 m²; montajlı kargo almaz
    expect(computeQuote(pr, { series: 'NOVA', width_cm: 40, height_cm: 60, qty: 2, service: 'montajli', mount: 'kancali', kasa: 'kalin' })).toMatchObject({ totalM2: 2, rawTotal: 1160, productTotal: 1200, serviceFee: 0, grandTotal: 1200 });
    expect(computeQuote(pr, { series: 'Nova', width_cm: 500, height_cm: 100, qty: 1, service: 'demonte', mount: null, kasa: 'kalin' })).toEqual({ error: 'olcu_disi' });
  });
});
