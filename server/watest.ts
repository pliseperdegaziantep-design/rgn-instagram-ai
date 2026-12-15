// Meta inceleme (App Review) test mesajı — YALNIZ Meta'nın verdiği TEST numarasından, YALNIZ sahibin kendi telefonuna,
// YALNIZ Meta'nın örnek şablonu "hello_world" (en_US). Ferhat'ın onayladığı tek gönderim yolu budur (15.12.2026).
//
// Gerçek hat (0530, WhatsApp Business uygulaması / coexistence) yalnız oku kipinde kalır: bu dosya whatsapp.ts'teki waPost'u
// kullanmaz ve açmaz; kendi küçük fetch'iyle yalnız test numarasının /{phone_id}/messages ucuna gider.
// Korumalar:
//  - WA_TEST_PHONE_NUMBER_ID, WA_TEST_TOKEN, WA_TEST_TO ortam değişkenlerinden biri yoksa özellik yok (404).
//  - Test numarası kimliği, kayıtlı herhangi bir gerçek WhatsApp bağlantısının numara kimliğiyle aynıysa reddedilir.
//  - Alıcı istek gövdesinden alınmaz (gövde boş olmalı); yalnız WA_TEST_TO. Şablon sabit: hello_world / en_US.
//  - Yalnız sahip/yönetici (integrations.manage), oturumla (API anahtarıyla değil); saatte en çok 5 deneme; her deneme denetim kaydına yazılır.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, forbidden, notFound, HttpError, decrypt } from './http.js';
import { audit } from './settings.js';
import { metaConfig } from './meta/graph.js';

export const WA_TEST_TEMPLATE = 'hello_world';
export const WA_TEST_LANG = 'en_US';
export const WA_TEST_HOURLY_LIMIT = 5;
const ACTION = 'whatsapp.test_send';

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Ortamdan test yapılandırması; eksik ya da biçimsizse null (özellik kapalı). */
export function waTestConfig() {
  const phoneId = digits(process.env.WA_TEST_PHONE_NUMBER_ID);
  const token = String(process.env.WA_TEST_TOKEN ?? '').trim();
  const to = digits(process.env.WA_TEST_TO);
  if (!/^\d{5,25}$/.test(phoneId) || token.length < 20 || !/^\d{8,15}$/.test(to)) return null;
  return { phoneId, token, to };
}

export function maskPhone(to: string) {
  return to.length <= 6 ? '•'.repeat(to.length) : `+${to.slice(0, 2)} ${'•'.repeat(Math.max(3, to.length - 6))} ${to.slice(-4)}`;
}

/** Test numarası kimliği kayıtlı gerçek bir WhatsApp bağlantısına (yalnız oku hattı) ait mi? Tüm çalışma alanlarına bakılır. */
async function collidesWithRealNumber(phoneId: string) {
  const rows = await q<any>(`SELECT external_account_id, token_enc FROM connections WHERE provider='whatsapp'`);
  for (const r of rows) {
    if (digits(r.external_account_id) === phoneId) return true;
    try {
      const c = JSON.parse(decrypt(r.token_enc));
      if (digits(c?.phone_number_id) === phoneId) return true;
    } catch {
      /* çözülemeyen kayıt: dış kimlik karşılaştırması yeterli */
    }
  }
  return false;
}

async function sendHelloWorld(cfg: { phoneId: string; token: string; to: string }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${metaConfig.graphBase}/${metaConfig.version}/${cfg.phoneId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: cfg.to, type: 'template', template: { name: WA_TEST_TEMPLATE, language: { code: WA_TEST_LANG } } }),
      signal: ctl.signal,
    });
    const data: any = await r.json().catch(() => ({}));
    if (!r.ok || data?.error) throw new HttpError(502, `Meta test mesajını kabul etmedi: ${String(data?.error?.error_user_msg ?? data?.error?.message ?? r.status).slice(0, 200)}`, 'WA_TEST_REJECTED');
    const id = String(data?.messages?.[0]?.id ?? '');
    if (!id) throw new HttpError(502, 'Meta mesaj kimliği döndürmedi.', 'WA_TEST_REJECTED');
    return id;
  } catch (e: any) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, e?.name === 'AbortError' ? 'Meta zaman aşımı' : 'Meta erişilemedi', 'WA_TEST_REJECTED');
  } finally {
    clearTimeout(t);
  }
}

export async function registerWaTest(app: FastifyInstance) {
  app.get('/api/ws/whatsapp/test-send', async (req) => {
    await wsAuth(req, 'integrations.manage');
    const cfg = waTestConfig();
    if (!cfg) return { enabled: false, to_masked: null };
    return { enabled: true, to_masked: maskPhone(cfg.to), template: WA_TEST_TEMPLATE };
  });

  app.post('/api/ws/whatsapp/test-send', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const cfg = waTestConfig();
    if (!cfg) throw notFound('Meta inceleme testi kapalı.');
    if (ctx.via !== 'session') throw forbidden('Test mesajı yalnız oturum açmış sahip/yönetici tarafından gönderilebilir.');
    // Alıcı, şablon vb. hiçbir alan dışarıdan alınmaz
    const parsed = z.object({}).strict().safeParse(req.body ?? {});
    if (!parsed.success) throw bad('Bu uç hiçbir parametre almaz; alıcı ve şablon sabittir.');
    if (await collidesWithRealNumber(cfg.phoneId)) {
      await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: ACTION, meta: { ok: false, reason: 'real_number' } });
      throw forbidden('Test numarası kimliği gerçek WhatsApp hattıyla aynı; gönderim reddedildi. WA_TEST_PHONE_NUMBER_ID yalnız Meta test numarası olmalı.');
    }
    const used = await one<any>(`SELECT count(*)::int n FROM audit_events WHERE action=$1 AND created_at > now() - interval '1 hour' AND coalesce(meta->>'reason','') <> 'rate_limit'`, [ACTION]);
    if (used.n >= WA_TEST_HOURLY_LIMIT) {
      await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: ACTION, meta: { ok: false, reason: 'rate_limit' } });
      throw new HttpError(429, `Saatte en çok ${WA_TEST_HOURLY_LIMIT} test mesajı gönderilebilir.`, 'RATE_LIMIT');
    }
    try {
      const id = await sendHelloWorld(cfg);
      await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: ACTION, targetId: id, meta: { ok: true, template: WA_TEST_TEMPLATE, to: maskPhone(cfg.to), phone_number_id: cfg.phoneId } });
      return { ok: true, message_id: id, to_masked: maskPhone(cfg.to), template: WA_TEST_TEMPLATE };
    } catch (e: any) {
      await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: ACTION, meta: { ok: false, reason: 'meta_error', error: String(e?.message ?? e).slice(0, 200) } });
      throw e;
    }
  });
}
