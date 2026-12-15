// Güvenlik sertleştirmesi: başlıklar, hesap kilidi, CSRF, oturum sabitleme.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, pool, App } from './helpers.js';

let app: App;
beforeAll(async () => {
  app = await freshApp();
  await signup(app, 'sec@test.local', 'Güvenlik');
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const login = (password: string, extra: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-rgn': '1', ...extra }, payload: { email: 'sec@test.local', password } });

describe('Güvenlik başlıkları', () => {
  it('API yanıtları önbelleğe alınmaz, çerçevelenemez, MIME tahmini kapalı', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/public/config' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(String(r.headers['content-security-policy'])).toContain("frame-ancestors 'none'");
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
  it('iç hata ayrıntısı ve yığın izi istemciye dönmez', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-rgn': '1', 'content-type': 'application/json' }, payload: '{bozuk' });
    expect(r.body).not.toMatch(/at .*\.ts:\d+/);
  });
});

describe('CSRF', () => {
  it('özel başlık olmadan değişiklik isteği reddedilir', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'sec@test.local', password: 'x' } });
    expect(r.statusCode).toBe(403);
  });
});

describe('Giriş koruması', () => {
  it('olmayan kullanıcı ve yanlış şifre aynı mesajı verir', async () => {
    const a = await login('yanlis-sifre');
    const b = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-rgn': '1' }, payload: { email: 'yok@test.local', password: 'x' } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error).toBe(b.json().error);
  });
  it('aynı hesaba çok sayıda hatalı denemeden sonra doğru şifre de 15 dk kilitlenir', async () => {
    for (let i = 0; i < 10; i++) await login('yanlis-' + i);
    const r = await login('GucluSifre123');
    expect(r.statusCode).toBe(429);
    expect(r.json().code).toBe('ACCOUNT_LOCKED');
    await pool.query(`DELETE FROM audit_events WHERE action='user.login_failed'`);
    expect((await login('GucluSifre123')).statusCode).toBe(200);
  });
  it('girişte eski oturum kapatılır (oturum sabitleme)', async () => {
    const first = await login('GucluSifre123');
    const old = String(first.cookies[0].value);
    await login('GucluSifre123', { cookie: `${first.cookies[0].name}=${old}` });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', cookies: { [first.cookies[0].name]: old } });
    expect(me.statusCode).toBe(401);
  });
});

describe('CSP ve arayüz uyumu', () => {
  it('index.html içindeki satır içi betiğin özeti CSP\'de izinli', async () => {
    const fs = await import('node:fs');
    const crypto = await import('node:crypto');
    const html = fs.readFileSync('web/index.html', 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const src = fs.readFileSync('server/app.ts', 'utf8');
    for (const s of inline) expect(src).toContain(`'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`);
  });
});
