// WhatsApp "yalnız oku / öğren" kipi: müşteriye hiçbir şey gönderilmez; geçmiş + gelen + telefondan cevaplar takma adla, ayıklanmış saklanır.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import { freshApp, signup, Client, drain, pool, App } from './helpers.js';
import { encrypt } from '../server/http.js';
import { redactWaText, waHash } from '../server/waprivacy.js';
import { extractPairs, judgePair, learnFromWhatsApp, waRetention } from '../server/walearn.js';

let app: App;
let c: Client;
let ws: string;
let connId: string;
const PNID = '106540352242922';
const META = { display_phone_number: '905300288903', phone_number_id: PNID };
const CUST = '905321234567';
const wrap = (field: string, value: any) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: META, ...value } }] }] });
const sign = (raw: string) => 'sha256=' + crypto.createHmac('sha256', 'test-meta-secret').update(raw).digest('hex');
async function hook(body: any, sig?: string) {
  const raw = JSON.stringify(body);
  return app.inject({ method: 'POST', url: '/api/webhooks/meta', payload: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig ?? sign(raw) } });
}
const ts = (minAgo: number) => String(Math.floor(Date.now() / 1000) - minAgo * 60);

beforeAll(async () => {
  app = await freshApp();
  const s = await signup(app, 'wa@test.local', 'Plise Perde Gaziantep');
  c = s.c; ws = s.wsId!;
  const creds = { mode: 'meta', phone_number_id: PNID, token: 'x'.repeat(40), coexist: true };
  connId = (await pool.query(`INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id,token_enc,public_key,config) VALUES ($1,'whatsapp','connected','WhatsApp test',$2,$3,'wa-test-key-1234567890','{"auto_reply":true}') RETURNING id`, [ws, PNID, encrypt(JSON.stringify(creds))])).rows[0].id;
  // Göç: eski bağlantı otomatik yanıtla kaydedilmiş olsa da yalnız oku kipine geçer
  await pool.query(`UPDATE connections SET config = config || '{"learn_only":true,"auto_reply":false}'::jsonb WHERE provider='whatsapp'`);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('KVKK ayıklama', () => {
  it('numara, e-posta, IBAN, TC, adres ve wa.me silinir; ölçü ve ilçe kalır', () => {
    const r = redactWaText('Merhaba 0532 123 45 67 numaramdan yazıyorum, mail ayse@ornek.com. IBAN TR33 0006 1005 1978 6457 8413 26, TC 12345678901. Adres: Akkent Mah. 134016 Nolu Cad. No: 2 Şahinbey. Ölçü 110x200 ve 245 cm, 3 adet. wa.me/905321234567');
    for (const bad of ['0532', 'ayse@', 'TR33', '12345678901', 'Akkent', '905321234567']) expect(r.text, r.text).not.toContain(bad);
    for (const keep of ['110x200', '245 cm', '3 adet', 'Şahinbey']) expect(r.text, r.text).toContain(keep);
  });
  it('anahtarlı özet: kararlı, düz SHA-256 değil', () => {
    expect(waHash(CUST)).toMatch(/^[a-f0-9]{64}$/);
    expect(waHash('+90 532 123 45 67')).toBe(waHash(CUST));
    expect(waHash(CUST)).not.toBe(crypto.createHash('sha256').update(CUST).digest('hex'));
  });
});

describe('yalnız oku kipi', () => {
  it('imzasız/yanlış imzalı webhook reddedilir', async () => {
    const r = await hook(wrap('messages', { messages: [] }), 'sha256=' + '0'.repeat(64));
    expect(r.statusCode).toBe(401);
  });

  it('gelen mesaj müşteriye hiçbir şey göndermez (waPost/fetch çağrılmaz), numara ve profil adı saklanmaz', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const r = await hook(wrap('messages', {
      contacts: [{ profile: { name: 'Ayşe Yılmaz' }, wa_id: CUST }],
      messages: [
        { from: CUST, id: 'wamid.IN1', timestamp: ts(30), type: 'text', text: { body: 'Merhaba, 0532 123 45 67 numaram. Cam balkona delmeden montaj yapıyor musunuz?' } },
        { from: CUST, id: 'wamid.R1', timestamp: ts(29), type: 'reaction', reaction: { emoji: '👍' } },
      ],
    }));
    expect(r.statusCode).toBe(200);
    await drain(80, true);
    expect(spy).not.toHaveBeenCalled();
    const conv = (await pool.query(`SELECT * FROM conversations WHERE workspace_id=$1 AND channel='whatsapp'`, [ws])).rows;
    expect(conv).toHaveLength(1);
    expect(conv[0].external_thread_id).toBe(`wah:${waHash(CUST)}`);
    expect(conv[0].status).toBe('closed');
    const dump = JSON.stringify([
      conv,
      (await pool.query(`SELECT * FROM messages WHERE workspace_id=$1`, [ws])).rows,
      (await pool.query(`SELECT * FROM contacts WHERE workspace_id=$1`, [ws])).rows,
      (await pool.query(`SELECT * FROM notifications WHERE workspace_id=$1`, [ws])).rows,
    ]);
    for (const bad of [CUST, '0532', 'Ayşe', 'Yılmaz']) expect(dump).not.toContain(bad);
    expect((await pool.query(`SELECT count(*)::int n FROM jobs WHERE type='wa_auto_reply'`)).rows[0].n).toBe(0);
    expect((await pool.query(`SELECT count(*)::int n FROM messages WHERE workspace_id=$1 AND (direction='out' OR delivery_status='draft')`, [ws])).rows[0].n).toBe(0);
  });

  it('aynı mesaj ikinci kez gelirse tekrar yazılmaz', async () => {
    await hook(wrap('messages', { messages: [{ from: CUST, id: 'wamid.IN1', timestamp: ts(30), type: 'text', text: { body: 'tekrar' } }] }));
    expect((await pool.query(`SELECT count(*)::int n FROM messages WHERE provider_message_id='wamid.IN1'`)).rows[0].n).toBe(1);
  });

  it('telefondan verilen cevap (smb_message_echoes) işletme cevabı olarak saklanır', async () => {
    await hook(wrap('smb_message_echoes', { message_echoes: [{ from: '905300288903', to: CUST, id: 'wamid.E1', timestamp: ts(25), type: 'text', text: { body: 'Evet, cam balkonda kancalı sistemle delmeden takıyoruz. Şahinbey ve Şehitkamil\'e montaja geliyoruz.' } }] }));
    const m = (await pool.query(`SELECT direction, delivery_status, meta FROM messages WHERE provider_message_id='wamid.E1'`)).rows[0];
    expect(m.direction).toBe('out');
    expect(m.meta).toMatchObject({ via: 'business_app', source: 'echo' });
  });

  it('gelen kutusundan gönderim, taslak ve otomatik yanıtı açma engellenir', async () => {
    const conv = (await pool.query(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='whatsapp'`, [ws])).rows[0];
    const spy = vi.spyOn(globalThis, 'fetch');
    const view = await c.get(`/api/ws/inbox/${conv.id}`);
    expect(view.json.can_send_via_provider).toBe(false);
    const send = await c.post(`/api/ws/inbox/${conv.id}/messages`, { kind: 'send', body: 'Merhaba', idempotency_key: crypto.randomUUID() });
    expect(send.status).toBe(400);
    expect((await c.post(`/api/ws/inbox/${conv.id}/ai-draft`, {})).status).toBe(400);
    expect((await c.post('/api/ws/whatsapp/auto-reply', { enabled: true })).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('history: geçmiş parçası takma adla içe aktarılır, yön işletme numarasından; idempotent; geçmiş kapalı hatası bildirilir', async () => {
    const other = '905559998877';
    const hist = wrap('history', { history: [{ metadata: { phase: 0, chunk_order: 1, progress: 55 }, threads: [{ id: other, messages: [
      { from: other, id: 'wamid.H1', timestamp: ts(60 * 24 * 30), type: 'text', text: { body: 'Perdeyi kendim takabilir miyim, ölçüyü nasıl alırım?' } },
      { from: '905300288903', id: 'wamid.H2', timestamp: ts(60 * 24 * 30 - 5), type: 'text', text: { body: 'Tabii, her camı çıtanın iç kenarından ölçün, kurulum videosu da gönderiyoruz.' }, history_context: { status: 'read' } },
      { from: '905300288903', id: 'wamid.H3', timestamp: ts(60 * 24 * 30 - 4), type: 'media_placeholder' },
    ] }] }] });
    await hook(hist);
    await hook(hist);
    const rows = (await pool.query(`SELECT provider_message_id, direction, meta->>'source' src FROM messages WHERE provider_message_id LIKE 'wamid.H%' ORDER BY provider_message_id`)).rows;
    expect(rows.map((r) => [r.provider_message_id, r.direction, r.src])).toEqual([['wamid.H1', 'in', 'history'], ['wamid.H2', 'out', 'history'], ['wamid.H3', 'out', 'history']]);
    const cfg = (await pool.query(`SELECT config FROM connections WHERE id=$1`, [connId])).rows[0].config;
    expect(cfg.history_progress).toBe(55);
    await hook({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'history', value: { metadata: META, history: [{ errors: [{ code: 2593109, title: 'History sync is turned off' }] }] } }] }] });
    expect((await pool.query(`SELECT config FROM connections WHERE id=$1`, [connId])).rows[0].config.history_status).toBe('off');
    expect((await pool.query(`SELECT count(*)::int n FROM notifications WHERE workspace_id=$1 AND dedupe_key LIKE 'wahist:%'`, [ws])).rows[0].n).toBe(1);
  });

  it('smb_app_state_sync rehberi (ad/numara) hiçbir yere yazılmaz', async () => {
    const before = (await pool.query(`SELECT count(*)::int n FROM contacts`)).rows[0].n;
    await hook(wrap('smb_app_state_sync', { state_sync: [{ type: 'contact', contact: { full_name: 'Mehmet Demir', phone_number: '905551112233' }, action: 'add' }] }));
    expect((await pool.query(`SELECT count(*)::int n FROM contacts`)).rows[0].n).toBe(before);
    const all = JSON.stringify((await pool.query(`SELECT * FROM contacts`)).rows) + JSON.stringify((await pool.query(`SELECT * FROM messages`)).rows);
    expect(all).not.toContain('Mehmet');
    expect(all).not.toContain('905551112233');
  });
});

describe('WhatsApp\'tan öğrenme', () => {
  it('çift çıkarma ve süzgeç: fiyat / kapora / selamlaşma alınmaz', () => {
    const t = (m: number) => new Date(Date.now() - m * 60000);
    const pairs = extractPairs([
      { id: 'a', direction: 'in', body: 'Merhaba', created_at: t(10) },
      { id: 'b', direction: 'in', body: 'Montaj kaç günde yapılır?', created_at: t(9) },
      { id: 'c', direction: 'out', body: 'Ölçüden sonra genelde bir hafta içinde.', created_at: t(8) },
      { id: 'd', direction: 'in', body: 'Teşekkürler', created_at: t(7) },
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].question).toContain('Montaj kaç günde');
    expect(judgePair({ question: 'Metrekaresi kaç TL?', answer: 'Metrekaresi 1500 TL' })).toBe('price');
    expect(judgePair({ question: 'Sipariş için ne yapmalıyım acaba?', answer: 'Kapora gönderirseniz başlarız' })).toBe('prepay');
    expect(judgePair({ question: 'Tamam', answer: 'Teşekkürler' })).toBe('trivial');
  });

  it('kritik olmayan cevap kendiliğinden öğrenilir, kritik konu Ferhat\'a bir kez sorulur; hafıza belgesi yazılır; kaldırılabilir', async () => {
    // Kritik konu: garanti
    await hook(wrap('messages', { messages: [{ from: '905440001122', id: 'wamid.G1', timestamp: ts(20), type: 'text', text: { body: 'Perdelerin garantisi var mı, mekanizma bozulursa?' } }] }));
    await hook(wrap('smb_message_echoes', { message_echoes: [{ from: '905300288903', to: '905440001122', id: 'wamid.G2', timestamp: ts(19), type: 'text', text: { body: 'Mekanizmada iki yıl garantimiz var efendim.' } }] }));
    const r = await learnFromWhatsApp(ws);
    expect(r.learned).toBeGreaterThanOrEqual(2); // montaj (canlı) + ölçü (geçmiş)
    expect(r.asked).toBe(1);
    const again = await learnFromWhatsApp(ws);
    expect(again.asked + again.learned).toBe(0);
    expect((await pool.query(`SELECT count(*)::int n FROM approvals WHERE workspace_id=$1 AND status='pending' AND kind='knowledge_suggestion'`, [ws])).rows[0].n).toBe(1);
    const src = (await pool.query(`SELECT raw_text FROM knowledge_sources WHERE workspace_id=$1 AND title='WhatsApp soru-cevap hafızası (otomatik)'`, [ws])).rows[0];
    expect(src.raw_text).toContain('delmeden');
    expect(src.raw_text).not.toContain('garantisi var');
    for (const bad of [CUST, '0532']) expect(src.raw_text).not.toContain(bad);

    const panel = await c.get('/api/ws/whatsapp/learned');
    expect(panel.status).toBe(200);
    expect(panel.json.counts.learned).toBe(r.learned);
    const item = panel.json.items.find((i: any) => i.status === 'learned' && /delmeden/.test(i.answer));
    expect((await c.del(`/api/ws/whatsapp/learned/${item.id}`)).status).toBe(200);
    const src2 = (await pool.query(`SELECT raw_text FROM knowledge_sources WHERE workspace_id=$1 AND title='WhatsApp soru-cevap hafızası (otomatik)'`, [ws])).rows[0];
    expect(src2?.raw_text ?? '').not.toContain('delmeden');
    await drain(80, true);
  });

  it('Plisa V2 okuma ucu anahtarsız kapalıdır', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/public/plisa/wa-memory', payload: { widget_key: 'xxxxxxxxxx', q: 'montaj' } });
    expect(r.statusCode).toBe(401);
  });

  it('12 ay saklama: eski mesajlar ve öğrenilenler silinir; ham numaralı eski kayıt takma ada çevrilir', async () => {
    await pool.query(`UPDATE messages SET created_at = now() - interval '13 months' WHERE provider_message_id LIKE 'wamid.H%'`);
    await pool.query(`UPDATE wa_learned SET msg_at = now() - interval '13 months' WHERE question ILIKE '%ölçüyü%'`);
    // Eski düzenden kalan ham numaralı sohbet
    const ct = (await pool.query(`INSERT INTO contacts(workspace_id,name,phone,source) VALUES ($1,'Ali Veli','+905331112233','whatsapp') RETURNING id`, [ws])).rows[0].id;
    const cv = (await pool.query(`INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id) VALUES ($1,$2,'whatsapp',$3,'WhatsApp · Ali Veli','wa:905331112233') RETURNING id`, [ws, connId, ct])).rows[0].id;
    await pool.query(`INSERT INTO messages(workspace_id,conversation_id,direction,body,external_ref,meta) VALUES ($1,$2,'in','Numaram 0533 111 22 33','wamid.L1','{"wa_id":"905331112233"}')`, [ws, cv]);
    const r = await waRetention();
    expect(r.deleted_messages).toBeGreaterThanOrEqual(3);
    expect((await pool.query(`SELECT count(*)::int n FROM messages WHERE provider_message_id LIKE 'wamid.H%'`)).rows[0].n).toBe(0);
    expect((await pool.query(`SELECT count(*)::int n FROM wa_learned WHERE question ILIKE '%ölçüyü%'`)).rows[0].n).toBe(0);
    const dump = JSON.stringify((await pool.query(`SELECT * FROM conversations WHERE id=$1`, [cv])).rows) + JSON.stringify((await pool.query(`SELECT * FROM messages WHERE conversation_id=$1`, [cv])).rows) + JSON.stringify((await pool.query(`SELECT * FROM contacts WHERE id=$1`, [ct])).rows);
    for (const bad of ['905331112233', '0533', 'Ali Veli']) expect(dump).not.toContain(bad);
  });
});
