// Personel sohbeti — SAHTE (mock) yapay zekâ sağlayıcısıyla: uçlar, kişiye/markaya özel erişim, kota kaydı ve yeni roller.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { freshApp, signup, pool, App } from './helpers.js';
import { systemPrompt } from '../server/ai/agents.js';

let app: App;
beforeAll(async () => {
  app = await freshApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('Personel sohbeti', () => {
  it('personel listesi CEO dahil 17 kişiyi döndürür', async () => {
    const { c } = await signup(app, 'ceo@test.local', 'CEO Marka');
    const r = await c.get('/api/ws/staff');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const roles = r.json.staff.map((s: any) => s.role);
    expect(roles).toContain('ceo');
    expect(roles).toContain('cfo');
    expect(roles).toContain('local_seo_specialist');
    expect(r.json.staff.length).toBe(19);
    expect(roles).toContain('accountant');
    expect(roles).toContain('lawyer');
    expect(r.json.staff.find((s: any) => s.role === 'ceo').has_expertise).toBe(true);
    // Uzmanlık metni istemciye sızmaz
    expect(JSON.stringify(r.json)).not.toContain('Uzmanlık notu');
    const ag = await c.get('/api/agents');
    expect(JSON.stringify(ag.json)).not.toContain('Uzmanlık notu');
  });

  it('sohbet açar, devam eder, geçmişi saklar ve kullanım kaydeder', async () => {
    const { c, wsId } = await signup(app, 'sohbet@test.local', 'Sohbet Marka');
    const r1 = await c.post('/api/ws/staff/ceo/chat', { message: 'Bu haftanın önceliği ne olmalı?' });
    expect(r1.status, JSON.stringify(r1.json)).toBe(200);
    expect(r1.json.chat_id).toBeTruthy();
    expect(r1.json.message.role).toBe('assistant');
    const r2 = await c.post('/api/ws/staff/ceo/chat', { chat_id: r1.json.chat_id, message: 'Biraz daha aç' });
    expect(r2.status).toBe(200);
    expect(r2.json.chat_id).toBe(r1.json.chat_id);
    const d = await c.get(`/api/ws/staff/chats/${r1.json.chat_id}`);
    expect(d.json.messages.length).toBe(4);
    const list = await c.get('/api/ws/staff/ceo/chats');
    expect(list.json.length).toBe(1);
    const u = await pool.query('SELECT count(*) n FROM usage_events WHERE workspace_id=$1', [wsId]);
    expect(Number(u.rows[0].n)).toBe(2);
    // Yanlış personelle aynı sohbete yazılamaz
    expect((await c.post('/api/ws/staff/cfo/chat', { chat_id: r1.json.chat_id, message: 'x' })).status).toBe(404);
    // Bilinmeyen personel
    expect((await c.post('/api/ws/staff/yok/chat', { message: 'x' })).status).toBe(404);
  });

  it('başka kullanıcı/marka sohbeti göremez', async () => {
    const a = await signup(app, 'a@test.local', 'A Marka');
    const b = await signup(app, 'b@test.local', 'B Marka');
    const r = await a.c.post('/api/ws/staff/cfo/chat', { message: 'Nakit durumu' });
    expect(r.status).toBe(200);
    expect((await b.c.get(`/api/ws/staff/chats/${r.json.chat_id}`)).status).toBe(404);
    expect((await b.c.post('/api/ws/staff/cfo/chat', { chat_id: r.json.chat_id, message: 'sız' })).status).toBe(404);
  });

  it('yeni rollerin görev istemi uzmanlık notlarını içerir, eski rollerinki değişmez', () => {
    const brand = { name: 'X' };
    expect(systemPrompt({ productName: 'P', role: 'ceo', brand, facts: [], format: 'report_summary' })).toContain('UZMANLIK NOTLARIN');
    expect(systemPrompt({ productName: 'P', role: 'copywriter', brand, facts: [], format: 'caption' })).not.toContain('UZMANLIK NOTLARIN');
  });

  it('yeni roller görev olarak da çalışır', async () => {
    const { c } = await signup(app, 'gorev@test.local', 'Görev Marka');
    const r = await c.post('/api/ws/tasks', { agent_role: 'ceo', goal: 'Haftalık CEO notu hazırla', format: 'report_summary' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
  });
});
