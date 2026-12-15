// Site botu gelen kutusu: kurala dayalı çıkarım (şehir, ölçü, ürün, fiyat, sonuç), liste filtreleri, okundu, talep, YZ özeti.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { freshApp, signup, pool, App, Client } from './helpers.js';
import { extractInsights, detectPlace, detectMeasures, detectProducts, classifyOutcome, pageKind, maskPersonal, findPhone } from '../server/chatinsight.js';
import { cleanSummary, summarizeSessions } from '../server/sitechatinbox.js';

const u = (text: string) => ({ role: 'user', text });
const b = (text: string) => ({ role: 'bot', text });

describe('sohbet çıkarımı (kural)', () => {
  it('şehir ve ilçe', () => {
    expect(detectPlace("İstanbul'dayım, Kadıköy").city).toBe('İstanbul');
    expect(detectPlace("İstanbul'dayım, Kadıköy").district).toBe('Kadıköy');
    expect(detectPlace('istanbulda oturuyorum')).toEqual({ city: 'İstanbul', district: null });
    expect(detectPlace('Antepten yazıyorum')).toEqual({ city: 'Gaziantep', district: null });
    expect(detectPlace('şahinbeyde ev')).toEqual({ city: 'Gaziantep', district: 'Şahinbey' });
    expect(detectPlace('aydınlatma ve vanaya bakın')).toEqual({ city: null, district: null });
    expect(detectPlace('ANKARA Çankaya')).toEqual({ city: 'Ankara', district: 'Çankaya' });
    // ilçe başka ile aitse ilçe düşer
    expect(detectPlace('İzmir Kadıköy')).toEqual({ city: 'İzmir', district: null });
  });

  it('ölçüler', () => {
    expect(detectMeasures('6 kanat 49 cm, 5 kanat 47 cm')).toEqual(['6 kanat 49 cm', '5 kanat 47 cm']);
    expect(detectMeasures('3 adet pencere 120x150')).toEqual(['3 pencere 120×150 cm']);
    expect(detectMeasures('ölçü 120 x 150 cm')).toEqual(['120×150 cm']);
    expect(detectMeasures('en 80 boy 200')).toEqual(['80×200 cm']);
    expect(detectMeasures('eni 75,5 cm')).toEqual(['75.5 cm']);
    expect(detectMeasures('numaram 0532 111 22 33')).toEqual([]);
    expect(detectMeasures('2 tane lazım')).toEqual([]);
  });

  it('ürün', () => {
    expect(detectProducts('Nova Premium istiyorum')).toEqual(['Nova Premium']);
    expect(detectProducts('nova serisi ve nano clean')).toEqual(['Nova', 'Nano Clean']);
    expect(detectProducts('honeycomb petek perde')).toEqual(['Honeycomp']);
    expect(detectProducts('renovasyon yapıyoruz')).toEqual([]);
  });

  it('fiyat verildi / soruldu, sipariş niyeti, sayfa türü, telefon yalnız bayrak', () => {
    const a = extractInsights([u('Nova fiyatı ne kadar?'), b('Toplam 2.450 TL. Başka ölçü var mı?')], 'https://pliseperdegaziantep.com/urun/nova');
    expect(a.price_asked).toBe(true);
    expect(a.price_given).toBe(true);
    expect(a.products).toEqual(['Nova']);
    expect(a.page_kind).toBe('urun');
    const c = extractInsights([u('fiyat 500 TL mi?'), b('Ölçünüzü yazar mısınız?')], 'https://x.com/');
    expect(c.price_given).toBe(false); // ziyaretçinin yazdığı tutar sayılmaz
    expect(c.page_kind).toBe('ana');
    const d = extractInsights([u('sipariş vermek istiyorum, 0532 111 22 33')], null);
    expect(d.order_intent).toBe(true);
    expect(d.has_phone).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/532|111 22/);
    expect(pageKind('https://x.com/olcu-rehberi')).toBe('olcu');
    expect(pageKind('https://x.com/blog/yazi')).toBe('diger');
    // bot fiyat verirken tek seri söylediyse ürün o seridir
    expect(extractInsights([u('fiyat?'), b('Nano Clean için toplam 1.200 TL.')]).products).toEqual(['Nano Clean']);
  });

  it('konu satırı ve kişisel veri maskeleme', () => {
    const i = extractInsights([u('Merhaba'), u('İstanbuldayım Nova için 6 kanat 49 cm, 5 kanat 47 cm fiyat nedir')]);
    expect(i.topic).toBe('Fiyat sordu · Nova · 2 ölçü · İstanbul');
    expect(extractInsights([u('selam'), u('Montaj Gaziantep dışında var mı acaba')]).topic).toContain('Montaj Gaziantep dışında');
    expect(maskPersonal('ara 0532 111 22 33 ya da a@b.com')).toBe('ara [telefon] ya da [e-posta]');
    expect(findPhone('+90 (532) 111 22 33')).toBe('905321112233');
    expect(findPhone('12345')).toBeNull();
    expect(cleanSummary('{"ozet": "Müşteri 0532 111 22 33 ölçü sordu"}')).toBe('Müşteri ölçü sordu');
  });

  it('sonuç sınıflandırması: talep > telefon > devir > yanıtsız > bilgi', () => {
    const base = { has_phone: false, user_msgs: 3, ended_on_question: false };
    expect(classifyOutcome({ has_lead: true, has_contact: true, handoff: true }, base)).toBe('talep');
    expect(classifyOutcome({ has_contact: true, handoff: true }, base)).toBe('telefon');
    expect(classifyOutcome({}, { ...base, has_phone: true })).toBe('telefon');
    expect(classifyOutcome({ handoff: true }, base)).toBe('devir');
    expect(classifyOutcome({}, { ...base, user_msgs: 1 })).toBe('yanitsiz');
    expect(classifyOutcome({}, { ...base, ended_on_question: true })).toBe('yanitsiz');
    expect(classifyOutcome({}, base)).toBe('bilgi');
  });
});

let app: App;
let owner: Client;
let wsId: string;
let widgetId: string;
const SECRET = 'test-secret-0123456789abcdef0123456789';
async function addSession(messages: any[], o: { page?: string; handoff?: boolean; ago?: string; cost?: number } = {}) {
  const r = await pool.query(
    `INSERT INTO chat_sessions(workspace_id,widget_id,token_hash,page_url,messages,msg_count,handoff,cost_usd,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() - $9::interval, now() - $9::interval) RETURNING id`,
    [wsId, widgetId, 'h' + Math.random(), o.page ?? null, JSON.stringify(messages), messages.filter((m) => m.role === 'user').length, !!o.handoff, o.cost ?? 0.01, o.ago ?? '1 minute'],
  );
  return r.rows[0].id as string;
}

beforeAll(async () => {
  app = await freshApp();
  const s = await signup(app, 'inbox@test.local', 'Plise Perde Gaziantep');
  owner = s.c;
  wsId = s.wsId!;
  await owner.get('/api/ws/site-chat');
  widgetId = (await pool.query(`SELECT id FROM chat_widgets WHERE workspace_id=$1`, [wsId])).rows[0].id;
});
afterAll(async () => { await app.close(); await pool.end(); });
afterEach(() => { delete process.env.SITE_LEAD_SECRET; delete process.env.SITE_LEAD_WORKSPACE; });

describe('site botu gelen kutusu API', () => {
  let sPrice: string, sPhone: string, sHand: string, sOld: string, sOrder: string;
  it('liste: dönem özeti, filtreler, arama, sayfa, sayfalama', async () => {
    sPrice = await addSession([u('Nova fiyatı ne kadar? İstanbuldayım 6 kanat 49 cm'), b('Toplam 2.450 TL.')], { page: 'https://pliseperdegaziantep.com/urun/nova' });
    sPhone = await addSession([u('ölçüye gelir misiniz'), b('Numaranızı yazar mısınız?'), u('0532 111 22 33 Şahinbey')], { page: 'https://pliseperdegaziantep.com/' });
    sHand = await addSession([u('ustayla görüşmek istiyorum'), b('Sizi ustamıza aktarıyorum.')], { handoff: true, page: 'https://pliseperdegaziantep.com/olcu-rehberi' });
    sOrder = await addSession([u('sipariş vermek istiyorum Honeycomb')], { ago: '3 hours' });
    sOld = await addSession([u('merhaba'), b('Merhaba!')], { ago: '10 days' });

    const all = (await owner.get('/api/ws/site-chat/sessions?period=30d')).json;
    expect(all.total).toBe(5);
    expect(all.summary).toMatchObject({ sessions: 5, handoffs: 1, phones: 1, leads: 0, unread: 5 });
    expect(all.summary.cost).toBeCloseTo(0.05, 4);
    expect(all.stats.sessions).toBe(5); // "Bugün" sayfası için geriye uyum
    expect(all.sessions[0].id).toBe(sHand); // en yeni üstte
    const p = all.sessions.find((x: any) => x.id === sPrice);
    expect(p.insights).toMatchObject({ city: 'İstanbul', products: ['Nova'], measures: ['6 kanat 49 cm'], price_given: true, page_kind: 'urun' });
    expect(p.summary).toBe('Fiyat sordu · Nova · 6 kanat 49 cm · İstanbul');
    expect(p.outcome).toBe('yanitsiz'); // tek mesaj atıp ayrıldı
    expect(all.sessions.find((x: any) => x.id === sPhone).outcome).toBe('telefon');
    expect(all.sessions.find((x: any) => x.id === sHand).outcome).toBe('devir');
    expect(JSON.stringify(all.sessions)).not.toMatch(/532 ?111|905321112233/); // listede telefon yok
    const cached = (await pool.query(`SELECT insights::text t FROM chat_sessions WHERE id=$1`, [sPhone])).rows[0].t;
    expect(cached).not.toMatch(/532|111 22/);

    const ids = async (qs: string) => (await owner.get('/api/ws/site-chat/sessions?' + qs)).json.sessions.map((x: any) => x.id).sort();
    expect(await ids('period=7d')).toEqual([sPrice, sPhone, sHand, sOrder].sort());
    expect(await ids('period=all')).toHaveLength(5);
    expect(await ids('period=30d&filter=handoff')).toEqual([sHand]);
    expect(await ids('period=30d&filter=phone')).toEqual([sPhone]);
    expect(await ids('period=30d&filter=price')).toEqual([sPrice]);
    expect(await ids('period=30d&filter=order')).toEqual([sOrder, sPhone].sort());
    expect(await ids('period=30d&page=urun')).toEqual([sPrice]);
    expect(await ids('period=30d&page=olcu')).toEqual([sHand]);
    expect(await ids('period=30d&page=ana')).toEqual([sPhone]);
    expect(await ids('period=30d&q=honeycomb')).toEqual([sOrder]);
    expect(await ids('period=30d&q=' + encodeURIComponent('%'))).toEqual([]);
    expect(await ids('period=30d&filter=bilinmeyen')).toHaveLength(5); // geçersiz değer varsayılana düşer
    const pg1 = (await owner.get('/api/ws/site-chat/sessions?period=30d&limit=2&offset=0')).json;
    const pg3 = (await owner.get('/api/ws/site-chat/sessions?period=30d&limit=2&offset=4')).json;
    expect(pg1.sessions).toHaveLength(2);
    expect(pg3.sessions.map((x: any) => x.id)).toEqual([sOld]);
  });

  it('ayrıntı telefonu gösterir; okundu / okunmadı / tümü okundu kullanıcıya özeldir', async () => {
    const d = (await owner.get(`/api/ws/site-chat/sessions/${sPhone}`)).json;
    expect(d.phone).toBe('905321112233');
    expect(d.messages).toHaveLength(3);
    expect(d.unread).toBe(true);
    expect((await owner.post(`/api/ws/site-chat/sessions/${sPhone}/read`, { read: true })).status).toBe(200);
    let l = (await owner.get('/api/ws/site-chat/sessions?period=30d&filter=unread')).json;
    expect(l.sessions.map((x: any) => x.id)).not.toContain(sPhone);
    expect(l.summary.unread).toBe(4);
    // yeni mesaj gelince yine okunmamış
    await pool.query(`UPDATE chat_sessions SET updated_at=now() WHERE id=$1`, [sPhone]);
    l = (await owner.get('/api/ws/site-chat/sessions?period=30d&filter=unread')).json;
    expect(l.sessions.map((x: any) => x.id)).toContain(sPhone);
    await owner.post('/api/ws/site-chat/read-all', {});
    expect((await owner.get('/api/ws/site-chat/sessions?period=30d')).json.summary.unread).toBe(0);
    await owner.post(`/api/ws/site-chat/sessions/${sPrice}/read`, { read: false });
    expect((await owner.get('/api/ws/site-chat/sessions?period=30d&filter=unread')).json.sessions.map((x: any) => x.id)).toEqual([sPrice]);
    // başka kullanıcı (başka marka) bu sohbetleri göremez
    const o = await signup(app, 'inbox-other@test.local', 'Başka');
    expect((await o.c.get(`/api/ws/site-chat/sessions/${sPhone}`)).status).toBe(404);
    expect((await o.c.post(`/api/ws/site-chat/sessions/${sPhone}/read`, {})).status).toBe(404);
    expect((await o.c.post(`/api/ws/site-chat/sessions/${sPhone}/lead`, {})).status).toBe(404);
    expect((await o.c.get('/api/ws/site-chat/sessions?period=all')).json.total).toBe(0);
  });

  it('talep oluştur: telefon yoksa ya da köprü kapalıysa olmaz; varsa site_leads + gelen kutusu, ikinci kez oluşmaz', async () => {
    expect((await owner.post(`/api/ws/site-chat/sessions/${sPrice}/lead`, {})).status).toBe(400);
    const off = await owner.post(`/api/ws/site-chat/sessions/${sPhone}/lead`, {});
    expect(off.status).toBe(400);
    expect(off.json.error).toMatch(/köprüsü/);
    process.env.SITE_LEAD_SECRET = SECRET;
    process.env.SITE_LEAD_WORKSPACE = wsId;
    const r = await owner.post(`/api/ws/site-chat/sessions/${sPhone}/lead`, {});
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.lead.status).toBe('bekliyor');
    const lead = (await pool.query(`SELECT * FROM site_leads WHERE workspace_id=$1`, [wsId])).rows;
    expect(lead).toHaveLength(1);
    expect(lead[0]).toMatchObject({ channel: 'site_sohbet', city: 'Gaziantep', district: 'Şahinbey', service: 'montajli' });
    expect(lead[0].istek).not.toMatch(/0532|111 22/);
    const sess = (await pool.query(`SELECT contact_id, conversation_id FROM chat_sessions WHERE id=$1`, [sPhone])).rows[0];
    expect(sess.conversation_id).toBe(lead[0].conversation_id);
    expect((await pool.query(`SELECT phone FROM contacts WHERE id=$1`, [sess.contact_id])).rows[0].phone).toBe('+905321112233');
    expect((await pool.query(`SELECT count(*)::int n FROM jobs WHERE type='site_lead_send'`)).rows[0].n).toBeGreaterThanOrEqual(1);
    const again = await owner.post(`/api/ws/site-chat/sessions/${sPhone}/lead`, {});
    expect(again.json.already).toBe(true);
    const l = (await owner.get('/api/ws/site-chat/sessions?period=30d&filter=lead')).json;
    expect(l.sessions.map((x: any) => x.id)).toEqual([sPhone]);
    expect(l.sessions[0].outcome).toBe('talep');
    expect(l.summary.leads).toBe(1);
  });

  it('YZ özeti: yalnız ≥3 mesajlı ve yerleşmiş sohbet, telefon saklanmaz, sınır dolunca çağrı yok', async () => {
    const long = await addSession([u('Merhaba'), b('Merhaba'), u('cam balkon için'), b('Kaç kanat?'), u('6 kanat 49 cm'), b('Nova için 2.000 TL.')], { ago: '20 minutes' });
    const short = await addSession([u('selam'), b('Merhaba')], { ago: '20 minutes' });
    await pool.query(`UPDATE workspaces SET ai_paused=true WHERE id=$1`, [wsId]);
    expect(await summarizeSessions(wsId)).toBe(0);
    await pool.query(`UPDATE workspaces SET ai_paused=false WHERE id=$1`, [wsId]);
    const before = (await pool.query(`SELECT count(*)::int n FROM usage_events WHERE workspace_id=$1`, [wsId])).rows[0].n;
    expect(await summarizeSessions(wsId)).toBe(1);
    const row = (await pool.query(`SELECT ai_summary, ai_summary_msgs FROM chat_sessions WHERE id=$1`, [long])).rows[0];
    expect(row.ai_summary).toContain('[TEST]');
    expect(row.ai_summary).not.toMatch(/0532|111 22|\[telefon\]/);
    expect(row.ai_summary_msgs).toBe(3);
    expect((await pool.query(`SELECT ai_summary FROM chat_sessions WHERE id=$1`, [short])).rows[0].ai_summary).toBeNull();
    expect((await pool.query(`SELECT count(*)::int n FROM usage_events WHERE workspace_id=$1`, [wsId])).rows[0].n).toBe(before + 1);
    expect(await summarizeSessions(wsId)).toBe(0); // önbellekte, tekrar çağrılmaz
    const l = (await owner.get('/api/ws/site-chat/sessions?period=30d')).json.sessions.find((x: any) => x.id === long);
    expect(l.summary_source).toBe('ai');
  });

  it('silme yalnız yetkiliyle ve okundu kayıtlarıyla birlikte', async () => {
    expect((await owner.del(`/api/ws/site-chat/sessions/${sOld}`)).status).toBe(200);
    expect((await owner.get(`/api/ws/site-chat/sessions/${sOld}`)).status).toBe(404);
  });
});
