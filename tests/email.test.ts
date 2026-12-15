// E-posta gönderimi: SMTP_HOST=test ile nodemailer JSON taşıyıcısı kullanılır (gerçek gönderim yapılmaz).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, drain, pool, App } from './helpers.js';
import { sentForTests } from '../server/mailer.js';

let app: App;
beforeAll(async () => {
  process.env.SMTP_HOST = 'test';
  process.env.SMTP_FROM = 'pliseperdegaziantep@gmail.com';
  app = await freshApp();
});
afterAll(async () => {
  delete process.env.SMTP_HOST;
  await app.close();
  await pool.end();
});

describe('E-posta gönderimi', () => {
  it('şifre sıfırlama e-postası kuyruktan gönderilir ve "sent" olur', async () => {
    const { c } = await signup(app, 'mail@test.local', 'Marka');
    await c.post('/api/auth/logout');
    const r = await app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'mail@test.local' }, headers: { 'x-rgn': '1' } });
    expect(r.statusCode).toBe(200);
    await drain(10);
    const row = (await pool.query(`SELECT status, sent_at FROM email_outbox WHERE to_email='mail@test.local' ORDER BY created_at DESC LIMIT 1`)).rows[0];
    expect(row.status).toBe('sent');
    expect(row.sent_at).not.toBeNull();
    expect(sentForTests.at(-1).body).toContain('/app/#/sifre-yenile?token=');
  });

  it('bağlantı testi giriş yapan kullanıcının adresine gider; entegrasyon "bağlı" görünür', async () => {
    const { c } = await signup(app, 'owner-mail@test.local', 'Marka 2');
    const t = await c.post('/api/ws/email/test');
    expect(t.json).toMatchObject({ ok: true, status: 'sent', to: 'owner-mail@test.local' });
    const conns = (await c.get('/api/ws/connections')).json;
    expect(conns.find((x: any) => x.key === 'email').status).toBe('connected');
  });

  it('davet e-postası gönderilir', async () => {
    const { c } = await signup(app, 'inviter@test.local', 'Marka 3');
    const r = await c.post('/api/ws/invitations', { email: 'yeni@test.local', role: 'editor' });
    expect(r.json.email_status).toBe('pending');
    await drain(10);
    expect(sentForTests.some((m) => m.to === 'yeni@test.local' && m.body.includes('/app/#/davet?token='))).toBe(true);
  });
});
