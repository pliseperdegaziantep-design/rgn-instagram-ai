// GA4, Google Ads ve TikTok bağlantıları — gerçek API yerine yerel sahte sunucu (canlı doğrulama sayılmaz).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { freshApp, signup, drain, pool, App, Client } from './helpers.js';

const B = 'http://127.0.0.1:4801';
const calls: { path: string; body: string; auth?: string; dev?: string }[] = [];
let server: http.Server;
let app: App;
let owner: Client;
let wsId: string;

function fake() {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const u = new URL(req.url!, B);
      calls.push({ path: u.pathname, body: raw, auth: req.headers.authorization, dev: req.headers['developer-token'] as string });
      const send = (code: number, o: any) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const form = new URLSearchParams(raw);
      if (u.pathname === '/token') {
        if (form.get('grant_type') === 'refresh_token') return send(200, { access_token: 'G_ACCESS2', expires_in: 3600 });
        if (form.get('code') === 'bad') return send(400, { error: 'invalid_grant', error_description: 'Kod geçersiz' });
        return send(200, { access_token: 'G_ACCESS', refresh_token: 'G_REFRESH', expires_in: 3600 });
      }
      if (u.pathname === '/admin/accountSummaries') return send(200, { accountSummaries: [{ displayName: 'Plise', propertySummaries: [{ property: 'properties/111', displayName: 'pliseperdegaziantep.com' }, { property: 'properties/222', displayName: 'pliseperdeoutlet.com' }] }] });
      if (u.pathname === '/data/properties/111:runReport')
        return send(200, { rows: [
          { dimensionValues: [{ value: '20261110' }, { value: 'Organic Search' }], metricValues: [{ value: '120' }, { value: '100' }, { value: '7' }, { value: '80' }] },
          { dimensionValues: [{ value: '20261110' }, { value: 'Paid Social' }], metricValues: [{ value: '40' }, { value: '38' }, { value: '2' }, { value: '20' }] },
        ] });
      if (u.pathname === '/ads/v26/customers:listAccessibleCustomers') return send(200, { resourceNames: ['customers/1234567890'] });
      if (u.pathname === '/ads/v26/customers/1234567890/googleAds:search')
        return send(200, { results: [{ campaign: { name: 'Plise Arama' }, segments: { date: '2026-11-10' }, metrics: { costMicros: '125500000', impressions: '3000', clicks: '90', conversions: 4.0 }, customer: { currencyCode: 'TRY' } }] });
      if (u.pathname === '/tt/oauth/token/') return send(200, { access_token: 'T_ACCESS', refresh_token: 'T_REFRESH', expires_in: 86400, open_id: 'o1', scope: 'user.info.basic,video.list' });
      if (u.pathname === '/tt/user/info/') return send(200, { data: { user: { display_name: 'pliseperdegaziantep', follower_count: 1500, likes_count: 9000, video_count: 3 } }, error: { code: 'ok' } });
      if (u.pathname === '/tt/video/list/') {
        const b = JSON.parse(raw || '{}');
        if (!b.cursor) return send(200, { data: { videos: [{ id: 'v1', title: 'Kancalı plise', view_count: 50000, like_count: 900, comment_count: 30, share_count: 120, create_time: 1794000000 }, { id: 'v2', title: 'Ölçü nasıl alınır', view_count: 3000, share_count: 4, create_time: 1793000000 }], cursor: 1793000000, has_more: true }, error: { code: 'ok' } });
        return send(200, { data: { videos: [{ id: 'v3', title: 'Vidalı montaj', view_count: 800, create_time: 1792000000 }], has_more: false }, error: { code: 'ok' } });
      }
      send(404, { error: { message: 'fake: ' + u.pathname } });
    });
  });
  return new Promise<void>((r) => server.listen(4801, '127.0.0.1', () => r()));
}

beforeAll(async () => {
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', GOOGLE_ADS_DEVELOPER_TOKEN: 'devtok',
    GOOGLE_AUTH_BASE: `${B}/auth`, GOOGLE_TOKEN_URL: `${B}/token`, GA_DATA_BASE: `${B}/data`, GA_ADMIN_BASE: `${B}/admin`, GADS_BASE: `${B}/ads`,
    TIKTOK_CLIENT_KEY: 'tkey', TIKTOK_CLIENT_SECRET: 'tsecret', TIKTOK_AUTH_BASE: `${B}/tt/auth`, TIKTOK_API_BASE: `${B}/tt`,
  });
  await fake();
  app = await freshApp();
  const s = await signup(app, 'ext@test.local', 'Plise Perde Gaziantep');
  owner = s.c;
  wsId = s.wsId!;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  server.close();
});

async function connect(provider: string, code = 'ok-code') {
  const r = await owner.post(`/api/ws/oauth/${provider}/start`);
  expect(r.status).toBe(200);
  const state = new URL(r.json.url).searchParams.get('state');
  return app.inject({ method: 'GET', url: `/api/oauth/${provider}/callback?state=${state}&code=${code}` });
}

describe('Google Analytics 4', () => {
  it('izin URL\'i doğru kapsam ve çevrimdışı erişim ister; geçersiz state reddedilir', async () => {
    const r = await owner.post('/api/ws/oauth/ga4/start');
    const u = new URL(r.json.url);
    expect(u.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/analytics.readonly');
    expect(u.searchParams.get('access_type')).toBe('offline');
    const bad = await app.inject({ method: 'GET', url: `/api/oauth/ga4/callback?state=uydurma&code=x` });
    expect(bad.headers.location).toContain('hata=');
  });

  it('birden çok mülk varsa seçim ister; listede olmayan mülk reddedilir; seçimden sonra veri gelir', async () => {
    const cb = await connect('ga4');
    expect(cb.headers.location).toContain('baglandi=');
    let c = (await pool.query(`SELECT status, token_enc FROM connections WHERE workspace_id=$1 AND provider='ga4'`, [wsId])).rows[0];
    expect(c.status).toBe('pending_setup');
    expect(c.token_enc).not.toContain('G_ACCESS'); // şifreli saklanır
    const choices = (await owner.get('/api/ws/oauth/ga4/choices')).json;
    expect(choices.map((x: any) => x.id)).toEqual(['111', '222']);
    expect((await owner.post('/api/ws/oauth/ga4/select', { id: '999' })).status).toBe(400);
    expect((await owner.post('/api/ws/oauth/ga4/select', { id: '111' })).status).toBe(200);
    await drain(20);
    const rows = (await pool.query(`SELECT channel, sessions, key_events FROM ga4_daily WHERE workspace_id=$1 ORDER BY sessions DESC`, [wsId])).rows;
    expect(rows).toEqual([{ channel: 'Organic Search', sessions: 120, key_events: 7 }, { channel: 'Paid Social', sessions: 40, key_events: 2 }]);
    c = (await pool.query(`SELECT status FROM connections WHERE workspace_id=$1 AND provider='ga4'`, [wsId])).rows[0];
    expect(c.status).toBe('connected');
  });

  it('süresi dolan erişim anahtarı yenileme anahtarıyla yenilenir', async () => {
    const before = calls.filter((x) => x.path === '/token').length;
    await pool.query(`UPDATE connections SET token_expires_at=now() - interval '1 hour', token_enc=token_enc WHERE workspace_id=$1 AND provider='ga4'`, [wsId]);
    // token içindeki son kullanma zamanını geçmişe çek
    const { decrypt, encrypt } = await import('../server/http.js');
    const row = (await pool.query(`SELECT id, token_enc FROM connections WHERE workspace_id=$1 AND provider='ga4'`, [wsId])).rows[0];
    const t = JSON.parse(decrypt(row.token_enc));
    t.expires_at = Date.now() - 1000;
    await pool.query(`UPDATE connections SET token_enc=$2 WHERE id=$1`, [row.id, encrypt(JSON.stringify(t))]);
    await owner.post('/api/ws/oauth/ga4/sync');
    await drain(10);
    expect(calls.filter((x) => x.path === '/token').length).toBe(before + 1);
    expect(calls.filter((x) => x.path.endsWith(':runReport')).at(-1)!.auth).toBe('Bearer G_ACCESS2');
  });
});

describe('Google Ads', () => {
  it('tek hesap otomatik seçilir; geliştirici jetonu gönderilir; kampanya metrikleri reklam tablosuna yazılır', async () => {
    const cb = await connect('google_ads');
    expect(cb.headers.location).toContain('baglandi=');
    await drain(20);
    const m = (await pool.query(`SELECT campaign, spend, clicks, platform_conversions, currency FROM ad_metrics WHERE workspace_id=$1 AND source='google_ads_api'`, [wsId])).rows;
    expect(m).toEqual([{ campaign: 'Plise Arama', spend: 125.5, clicks: 90, platform_conversions: 4, currency: 'TRY' }]);
    expect(calls.find((x) => x.path.endsWith('googleAds:search'))!.dev).toBe('devtok');
  });
  it('kod geçersizse anlaşılır hata ile geri döner', async () => {
    const cb = await connect('google_ads', 'bad');
    expect(decodeURIComponent(String(cb.headers.location))).toContain('Kod geçersiz');
  });
});

describe('TikTok', () => {
  it('bağlanır, profil ve tüm sayfalardaki videolar çekilir', async () => {
    const cb = await connect('tiktok');
    expect(cb.headers.location).toContain('baglandi=');
    await drain(20);
    const v = (await pool.query(`SELECT video_id, view_count FROM tiktok_videos WHERE workspace_id=$1 ORDER BY view_count DESC`, [wsId])).rows;
    expect(v.map((x) => x.video_id)).toEqual(['v1', 'v2', 'v3']);
    const snap = (await pool.query(`SELECT followers FROM channel_snapshots WHERE workspace_id=$1`, [wsId])).rows[0];
    expect(Number(snap.followers)).toBe(1500);
    const ch = (await owner.get('/api/ws/channels')).json;
    expect(ch.tiktok.videos).toHaveLength(3);
    expect(ch.ga4.channels[0].channel).toBe('Organic Search');
    expect(ch.google_ads.campaigns[0].campaign).toBe('Plise Arama');
  });

  it('YZ büyüme bağlamı gerçek kanal verilerini içerir', async () => {
    const { growthContext } = await import('../server/growth.js');
    const txt = await growthContext(wsId);
    expect(txt).toContain('Organic Search');
    expect(txt).toContain('Kancalı plise');
    expect(txt).toContain('Plise Arama');
  });
});

describe('Yalıtım', () => {
  it('başka bir kullanıcı bu markanın kanal verisini göremez ve hesap seçemez', async () => {
    const o = await signup(app, 'ext-other@test.local', 'Başka');
    const ch = (await o.c.get('/api/ws/channels')).json;
    expect(ch.ga4.channels).toEqual([]);
    expect(ch.tiktok.videos).toEqual([]);
    expect((await o.c.post('/api/ws/oauth/ga4/select', { id: '111' })).status).toBe(404);
  });
});
