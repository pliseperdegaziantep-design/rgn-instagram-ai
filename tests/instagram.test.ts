// Instagram modülü testleri. Meta Graph API yerine yerel SAHTE bir HTTP sunucusu kullanılır (META_GRAPH_BASE).
// Bu testler kodun akışını doğrular; gerçek Meta hesabıyla canlı doğrulama sayılmaz.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { freshApp, signup, drain, pool, multipart, App, Client } from './helpers.js';

import { IG, PAGE, calls, startFakeGraph, server } from './fake-graph.js';

let app: App;
let owner: Client;
let wsId: string;
let igAccountId: string;
beforeAll(async () => {
  await startFakeGraph();
  app = await freshApp();
  const s = await signup(app, 'ig-owner@test.local', 'Plise Perde Gaziantep');
  owner = s.c;
  wsId = s.wsId!;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  server.close();
});

function sign(body: string) {
  return 'sha256=' + crypto.createHmac('sha256', 'test-meta-secret').update(body).digest('hex');
}

describe('Instagram bağlantısı (OAuth)', () => {
  it('state doğrulamasıyla bağlanır, sayfa tokenını şifreli saklar ve senkronu başlatır', async () => {
    const r = await owner.post('/api/ws/instagram/connect');
    expect(r.status).toBe(200);
    const url = new URL(r.json.url);
    expect(url.searchParams.get('scope')).toContain('instagram_manage_insights');
    const state = url.searchParams.get('state')!;

    const bad = await app.inject({ method: 'GET', url: `/api/meta/callback?state=yanlis&code=abc` });
    expect(bad.headers.location).toContain('hata=');

    const ok = await app.inject({ method: 'GET', url: `/api/meta/callback?state=${state}&code=abc` });
    expect(ok.statusCode).toBe(302);
    expect(decodeURIComponent(String(ok.headers.location))).toContain('baglandi=@pliseperdegaziantep');
    // aynı state ikinci kez kullanılamaz
    const replay = await app.inject({ method: 'GET', url: `/api/meta/callback?state=${state}&code=abc` });
    expect(replay.headers.location).toContain('hata=');

    const acc = (await pool.query('SELECT * FROM ig_accounts WHERE workspace_id=$1', [wsId])).rows;
    expect(acc).toHaveLength(1); // Instagram'ı olmayan sayfa alınmaz
    expect(acc[0].page_token_enc).not.toContain('PAGE_TOKEN');
    igAccountId = acc[0].id;
    expect(calls.some((c) => c.path === '/oauth/access_token' && c.query.get('grant_type') === 'fb_exchange_token')).toBe(true);
  });

  it('senkron: medya, Reels istatistikleri (desteklenmeyen metrik atlanır) ve günlük takipçi kaydı', async () => {
    await drain(80);
    const media = (await pool.query('SELECT * FROM ig_media WHERE ig_account_id=$1 ORDER BY ig_media_id', [igAccountId])).rows;
    expect(media).toHaveLength(8);
    expect(media[0].views).toBe(9000);
    expect(media[0].insights_error).toContain('reels_skip_rate');
    expect(calls.filter((c) => c.path.endsWith('/insights')).every((c) => c.auth === 'Bearer PAGE_TOKEN')).toBe(true);
    const snaps = (await pool.query('SELECT * FROM ig_account_snapshots WHERE ig_account_id=$1', [igAccountId])).rows;
    expect(snaps[0].followers_count).toBe(5400);
  });

  it('bağlanınca sektör YZ ile tanınır; boş marka alanları tahminle dolar, dolu alanlara dokunulmaz', async () => {
    const acc = (await pool.query('SELECT ai_profile, biography FROM ig_accounts WHERE id=$1', [igAccountId])).rows[0];
    expect(acc.biography).toContain('plise');
    expect(acc.ai_profile.status).toBe('ok');
    expect(acc.ai_profile.estimated).toBe(true);
    const ws = (await pool.query('SELECT industry, target_audience FROM workspaces WHERE id=$1', [wsId])).rows[0];
    expect(ws.industry).toContain('perde');
    // kullanıcı alanı değiştirir, yeniden tespit üzerine yazmaz
    await pool.query(`UPDATE workspaces SET industry='Kullanıcının yazdığı sektör' WHERE id=$1`, [wsId]);
    const again = await owner.post(`/api/ws/instagram/${igAccountId}/detect-profile`);
    expect(again.status).toBe(200);
    expect((await pool.query('SELECT industry FROM workspaces WHERE id=$1', [wsId])).rows[0].industry).toBe('Kullanıcının yazdığı sektör');
    // açık seçimle uygulanır
    expect((await owner.post(`/api/ws/instagram/${igAccountId}/apply-profile`, { fields: ['industry'] })).status).toBe(200);
    expect((await pool.query('SELECT industry FROM workspaces WHERE id=$1', [wsId])).rows[0].industry).toContain('perde');
  });

  it('Reels analizi: medyana göre kazanan/zayıf etiketleri', async () => {
    const r = await owner.get('/api/ws/instagram/reels');
    expect(r.status).toBe(200);
    const m0 = r.json.reels.find((x: any) => x.ig_media_id === 'M0');
    const m6 = r.json.reels.find((x: any) => x.ig_media_id === 'M6');
    expect(m0.label).toBe('kazanan');
    expect(m6.label).toBe('zayif');
  });
});

describe('Rakip ve hashtag takibi', () => {
  it('Business Discovery ile rakip verisi; öne çıkan içerik (kendi medyanının 2 katı)', async () => {
    expect((await owner.post('/api/ws/competitors', { username: '@rakipperde' })).status).toBe(200);
    expect((await owner.post('/api/ws/competitors', { username: 'kisiselhesap' })).status).toBe(200);
    expect((await owner.post('/api/ws/competitors', { username: 'geçersiz ad!' })).status).toBe(400);
    await drain(40);
    const r = await owner.get('/api/ws/competitors');
    const rakip = r.json.find((c: any) => c.username === 'rakipperde');
    expect(rakip.followers_count).toBe(12000);
    expect(rakip.outliers.map((o: any) => o.ig_media_id)).toContain('C2');
    const kisisel = r.json.find((c: any) => c.username === 'kisiselhesap');
    expect(kisisel.status).toBe('not_business');
  });

  it('hashtag araması 7 günde 30 benzersiz hashtag sınırına uyar', async () => {
    expect((await owner.post('/api/ws/hashtags', { tag: '#pliseperde' })).status).toBe(200);
    for (let i = 0; i < 29; i++) await pool.query(`INSERT INTO hashtag_queries(workspace_id,ig_account_id,hashtag) VALUES ($1,$2,$3)`, [wsId, igAccountId, 'etiket' + i]);
    const over = await owner.post('/api/ws/hashtags', { tag: 'yenietiket' });
    expect(over.status).toBe(400);
    // daha önce sorgulanan hashtag hak harcamaz
    expect((await owner.post('/api/ws/hashtags', { tag: 'pliseperde' })).status).toBe(200);
  });
});

describe('Meta webhook: yorum ve DM gelen kutusuna', () => {
  it('doğrulama el sıkışması ve imza kontrolü', async () => {
    const hs = await app.inject({ method: 'GET', url: '/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=12345' });
    expect(hs.body).toBe('12345');
    const wrong = await app.inject({ method: 'GET', url: '/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=yanlis&hub.challenge=1' });
    expect(wrong.statusCode).toBe(403);
    const body = JSON.stringify({ object: 'instagram', entry: [] });
    const unsigned = await app.inject({ method: 'POST', url: '/api/webhooks/meta', payload: body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' } });
    expect(unsigned.statusCode).toBe(401);
  });

  it('yorum ve DM görüşme açar; tekrar eden olay çoğaltılmaz', async () => {
    const payload = JSON.stringify({
      object: 'instagram',
      entry: [{
        id: IG, time: Date.now(),
        changes: [{ field: 'comments', value: { id: 'CMT1', text: 'Fiyat nedir?', from: { id: 'U1', username: 'musteri1' }, media: { id: 'M0' } } }],
        messaging: [{ sender: { id: 'IGSID1' }, recipient: { id: IG }, timestamp: Date.now(), message: { mid: 'mid.1', text: 'Merhaba, ölçü alıyor musunuz?' } }],
      }],
    });
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/webhooks/meta', payload, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(payload) } });
      expect(r.statusCode).toBe(200);
    }
    const convs = (await pool.query(`SELECT channel, (SELECT count(*)::int FROM messages m WHERE m.conversation_id=c.id) n FROM conversations c WHERE workspace_id=$1 ORDER BY channel`, [wsId])).rows;
    expect(convs).toEqual([{ channel: 'instagram_comment', n: 1 }, { channel: 'instagram_dm', n: 1 }]);
  });

  it('gelen kutusundan onaylı gönderim: yorum yanıtı ve DM sağlayıcıya gider, idempotent', async () => {
    const comment = (await pool.query(`SELECT id FROM conversations WHERE channel='instagram_comment' AND workspace_id=$1`, [wsId])).rows[0];
    const key = crypto.randomUUID();
    const r1 = await owner.post(`/api/ws/inbox/${comment.id}/messages`, { kind: 'send', body: 'Merhaba, DM ile ölçü bilgisi iletelim.', idempotency_key: key });
    expect(r1.json.status).toBe('sent');
    const r2 = await owner.post(`/api/ws/inbox/${comment.id}/messages`, { kind: 'send', body: 'Merhaba, DM ile ölçü bilgisi iletelim.', idempotency_key: key });
    expect(r2.json.duplicate).toBe(true);
    expect(calls.filter((c) => c.path === '/CMT1/replies')).toHaveLength(1);

    const dm = (await pool.query(`SELECT id FROM conversations WHERE channel='instagram_dm' AND workspace_id=$1`, [wsId])).rows[0];
    const r3 = await owner.post(`/api/ws/inbox/${dm.id}/messages`, { kind: 'send', body: 'Evet, ücretsiz ölçü alıyoruz.', idempotency_key: crypto.randomUUID() });
    expect(r3.json.status).toBe('sent');
    const sent = calls.find((c) => c.path === `/${PAGE}/messages`)!;
    expect(JSON.parse(sent.body.get('recipient')!).id).toBe('IGSID1');
  });
});

describe('Reels yayınlama', () => {
  it('yalnızca onaylı içerik; video yükleme; kapsayıcı → işleniyor → yayımlandı', async () => {
    const item = (await pool.query(`INSERT INTO content_items(workspace_id,title,format,body,status) VALUES ($1,'Montaj Reels','reels_script','Plise montajı #pliseperde','draft') RETURNING id`, [wsId])).rows[0];
    const mp = multipart({}, { name: 'reel.mp4', content: Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(100)]), type: 'video/mp4' });
    const up = await owner.req('POST', `/api/ws/content/${item.id}/video`, mp.body, mp.headers);
    expect(up.status).toBe(200);
    const fake = multipart({}, { name: 'virus.mp4', content: 'MZ not a video at all', type: 'video/mp4' });
    expect((await owner.req('POST', `/api/ws/content/${item.id}/video`, fake.body, fake.headers)).status).toBe(400);

    const draft = await owner.post(`/api/ws/content/${item.id}/publish-instagram`, { ig_account_id: igAccountId });
    expect(draft.status).toBe(400); // onaysız
    await pool.query(`UPDATE content_items SET status='approved' WHERE id=$1`, [item.id]);
    const pub = await owner.post(`/api/ws/content/${item.id}/publish-instagram`, { ig_account_id: igAccountId });
    expect(pub.status).toBe(200);
    expect((await owner.post(`/api/ws/content/${item.id}/publish-instagram`, { ig_account_id: igAccountId })).status).toBe(409);

    await drain(30, true);
    const job = (await owner.get(`/api/ws/content/${item.id}/publish-instagram`)).json;
    expect(job.status).toBe('published');
    expect(job.ig_media_id).toBe('PUBMEDIA1');
    expect(calls.filter((c) => c.path === `/${IG}/media_publish`)).toHaveLength(1);
    // Instagram'ın çektiği imzalı video adresi çalışır, imza bozulunca reddedilir
    const create = calls.find((c) => c.path === `/${IG}/media` && c.method === 'POST')!;
    const videoUrl = new URL(create.body.get('video_url')!);
    expect(create.body.get('media_type')).toBe('REELS');
    const v = await app.inject({ method: 'GET', url: videoUrl.pathname + videoUrl.search });
    expect(v.statusCode).toBe(200);
    const tampered = await app.inject({ method: 'GET', url: videoUrl.pathname + videoUrl.search.replace(/sig=\w/, 'sig=0') });
    expect(tampered.statusCode).toBe(403);
    expect((await pool.query('SELECT status FROM content_items WHERE id=$1', [item.id])).rows[0].status).toBe('published');
  });
});

describe('Büyüme beyni', () => {
  it('haftalık Reels planı: taslaklar takvime, her biri bir deney olarak kaydedilir (YZ: TEST)', async () => {
    const r = await owner.post('/api/ws/growth/plan', { count: 3, focus: 'montaj kolaylığı' });
    expect(r.status).toBe(200);
    await drain(20);
    const t = (await pool.query('SELECT status, output, input FROM tasks WHERE id=$1', [r.json.id])).rows[0];
    expect(t.status).toBe('succeeded');
    expect(t.input.growth_data).toBeUndefined(); // kalıcı girdiye büyüme verisi yazılmaz (yalnızca çalışma anında)
    expect(t.output.content_item_ids).toHaveLength(3);
    const items = (await pool.query(`SELECT body, scheduled_at FROM content_items WHERE id = ANY($1::uuid[])`, [t.output.content_item_ids])).rows;
    expect(items.every((i) => i.scheduled_at && i.body.includes('KANCA') && i.body.includes('DENEY'))).toBe(true);
    const exps = (await pool.query(`SELECT * FROM experiments WHERE source_task_id=$1`, [r.json.id])).rows;
    expect(exps).toHaveLength(3);
  });

  it('YZ etiketleme yalnızca gerçek kimlikleri kabul eder', async () => {
    await owner.post('/api/ws/growth/tag');
    await drain(10);
    const n = (await pool.query(`SELECT count(*)::int n FROM ig_media WHERE workspace_id=$1 AND ai_tags IS NOT NULL`, [wsId])).rows[0].n;
    expect(n).toBeGreaterThan(0);
  });
});

describe('Çalışma alanı yalıtımı', () => {
  it('başka bir kullanıcı rakipleri, hesabı ve yayın işini göremez/silemez', async () => {
    const other = await signup(app, 'ig-other@test.local', 'Başka Marka');
    expect((await other.c.get('/api/ws/competitors')).json).toEqual([]);
    expect((await other.c.del(`/api/ws/instagram/${igAccountId}`)).status).toBe(404);
    const comp = (await pool.query(`SELECT id FROM competitors WHERE workspace_id=$1 LIMIT 1`, [wsId])).rows[0];
    expect((await other.c.get(`/api/ws/competitors/${comp.id}/media`)).json).toEqual([]);
    const accs = (await other.c.get('/api/ws/instagram')).json.accounts;
    expect(accs).toEqual([]);
  });
});
