// pliseperdegaziantep.com Plisa V2 (site içi sohbet) -> RGN AI "Site botu" gelen kutusu. Sunucudan sunucuya, HMAC imzalı.
// Uç: POST /api/public/site-chat/sync
// İmza: x-rgn-timestamp (unix sn) + x-rgn-signature: sha256=HMAC(SITE_CHAT_SYNC_SECRET, `${ts}.${hamGövde}`); 5 dk pencere; sabit zamanlı karşılaştırma.
// Çalışma alanı: SITE_LEAD_WORKSPACE (site köprüsüyle aynı). Sır ya da çalışma alanı yoksa 503 (kapalı) döner, hiçbir şey yazılmaz.
// Kayıt: aynı chat_sessions tablosu (source='plisa_v2', external_id=Plisa oturum kimliği). Mesajlar kimlikleriyle tekilleştirilir (idempotent).
// KVKK: telefon YALNIZ müşteri sitedeki talep formunu (aydınlatma metniyle) gönderdiyse gelir; mevcut kişi mekanizmasına (intakeLead) yazılır.
//       Mesaj metinlerinden kart no, TC kimlik no, IBAN, telefon, e-posta burada da (ikinci kez) maskelenir. Sır/gövde log'a yazılmaz.
// Site talep oluşturduysa (lead_id) RGN ikinci talep AÇMAZ: sohbet "Talep oluştu" görünür, site köprüsü bu görüşmeyi siteye geri göndermez.
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tx } from './db.js';
import { HttpError } from './http.js';
import { intakeLead } from './modules.js';

export const SYNC_MAX_SKEW_SEC = 300;
export const SYNC_MAX_BODY = 65_536;
export const SYNC_MAX_STORED = 120;
export const PLISA_SOURCE = 'plisa_v2';
/** Bu önekli provider_message_id taşıyan görüşmeler site talep köprüsüne (sitelead.ts) gönderilmez: talep zaten sitede. */
export const PLISA_MSG_PREFIX = 'plisa_v2:';

export type PlisaSyncConfig = { secret: string; workspaceId: string };
export function plisaSyncConfig(env: Record<string, string | undefined> = process.env): PlisaSyncConfig | null {
  const secret = (env.SITE_CHAT_SYNC_SECRET ?? '').trim();
  const workspaceId = (env.SITE_LEAD_WORKSPACE ?? '').trim();
  if (secret.length < 32 || !/^[0-9a-f-]{36}$/i.test(workspaceId)) return null;
  return { secret, workspaceId };
}

export function syncSign(secret: string, ts: string, raw: string) {
  return `sha256=${crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')}`;
}

/** null = geçerli; aksi halde 'zaman' | 'imza'. */
export function verifySyncSignature(secret: string, ts: string | undefined, sig: string | undefined, raw: string, nowSec = Math.floor(Date.now() / 1000)): string | null {
  if (!ts || !/^\d{9,11}$/.test(ts) || Math.abs(nowSec - Number(ts)) > SYNC_MAX_SKEW_SEC) return 'zaman';
  if (!sig || !/^sha256=[0-9a-f]{64}$/.test(sig)) return 'imza';
  const a = Buffer.from(syncSign(secret, ts, raw));
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? null : 'imza';
}

/** İkinci savunma hattı: kart, IBAN, TC kimlik, telefon, e-posta maskelenir (site zaten maskeler). */
export function redactSyncText(input: string): string {
  return String(input ?? '')
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, '[e-posta]')
    .replace(/\bTR\s?\d{2}(?:[\s-]?\d{4}){5}[\s-]?\d{2}\b/gi, '[iban]')
    .replace(/(?:\+|00)\d{1,3}[\s-]?\(?\d{2,4}\)?(?:[\s-]?\d{2,4}){2,4}|(?:\b0|\b90|\+90)?[\s-]?\(?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b|\b0\s?\(?[2-4]\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g, '[telefon]')
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[kart]')
    .replace(/\b[1-9]\d{10}\b/g, '[kimlik_no]');
}

const iso = z.string().max(40).refine((s) => Number.isFinite(Date.parse(s)), 'tarih');
export const SyncBody = z.object({
  v: z.literal(1).optional(),
  conversation_id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  page_url: z.string().max(500).regex(/^https:\/\/[^\s]+$/).optional().nullable(),
  page_path: z.string().max(200).optional().nullable(),
  locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional().nullable(),
  started_at: iso.optional().nullable(),
  messages: z.array(z.object({
    id: z.string().regex(/^[A-Za-z0-9_.:-]{6,100}$/),
    role: z.enum(['user', 'assistant']),
    text: z.string().max(4000),
    at: iso,
  })).max(60).default([]),
  handoff: z.boolean().optional(),
  lead_id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional().nullable(),
  quote_no: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
});
export type SyncPayload = z.infer<typeof SyncBody>;

const TR_MOBILE = (p: string | null | undefined) => {
  const d = String(p ?? '').replace(/\D/g, '');
  const n = d.startsWith('90') ? d.slice(2) : d.startsWith('0') ? d.slice(1) : d;
  return /^5\d{9}$/.test(n) ? '+90' + n : null;
};
const clampDate = (s: string | null | undefined, now: number) => {
  const t = s ? Date.parse(s) : NaN;
  if (!Number.isFinite(t) || t > now + 5 * 60_000 || t < now - 30 * 86_400_000) return new Date(now).toISOString();
  return new Date(t).toISOString();
};

export type SyncResult = { session_id: string; created: boolean; added: number; skipped: number; contact: boolean };

/** Doğrulanmış yükü chat_sessions'a tekil (idempotent) yazar. */
export async function applyPlisaSync(ws: string, p: SyncPayload, now = Date.now()): Promise<SyncResult> {
  const pageUrl = p.page_url ?? (p.page_path && /^\/[\w\-./%]*$/.test(p.page_path) ? `https://pliseperdegaziantep.com${p.page_path}` : null);
  let origin: string | null = null;
  try { origin = pageUrl ? new URL(pageUrl).origin : null; } catch { origin = null; }
  const phone = p.lead_id ? TR_MOBILE(p.phone) : null; // telefon yalnız formla oluşan talep varsa kabul edilir
  return tx(async (c) => {
    let s = (await c.query(`SELECT id, messages, contact_id FROM chat_sessions WHERE workspace_id=$1 AND source=$2 AND external_id=$3 FOR UPDATE`, [ws, PLISA_SOURCE, p.conversation_id])).rows[0];
    let created = false;
    if (!s) {
      await c.query(`INSERT INTO chat_widgets(workspace_id,public_key) VALUES ($1,$2) ON CONFLICT (workspace_id) DO NOTHING`, [ws, crypto.randomBytes(18).toString('base64url')]);
      const w = (await c.query(`SELECT id FROM chat_widgets WHERE workspace_id=$1`, [ws])).rows[0];
      // token_hash bir sha256 çıktısı biçiminde DEĞİL: hiçbir widget belirteci bu oturuma eşlenemez.
      const tokenHash = `${PLISA_SOURCE}:${crypto.createHash('sha256').update(`${ws}|${p.conversation_id}`).digest('hex')}`;
      const ins = await c.query(
        `INSERT INTO chat_sessions(workspace_id,widget_id,token_hash,origin,page_url,source,external_id,locale,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) ON CONFLICT DO NOTHING RETURNING id`,
        [ws, w.id, tokenHash, origin, pageUrl, PLISA_SOURCE, p.conversation_id, p.locale ?? null, clampDate(p.started_at, now)],
      );
      created = ins.rowCount === 1;
      s = (await c.query(`SELECT id, messages, contact_id FROM chat_sessions WHERE workspace_id=$1 AND source=$2 AND external_id=$3 FOR UPDATE`, [ws, PLISA_SOURCE, p.conversation_id])).rows[0];
    }
    const have = new Set<string>((s.messages ?? []).map((m: any) => m?.id).filter(Boolean));
    const fresh = p.messages
      .filter((m) => !have.has(m.id) && m.text.trim())
      .filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i)
      .map((m) => ({ id: m.id, role: m.role === 'user' ? 'user' : 'bot', text: redactSyncText(m.text).slice(0, 2000), at: clampDate(m.at, now) }));
    const merged = [...(s.messages ?? []), ...fresh].sort((a: any, b: any) => String(a.at ?? '').localeCompare(String(b.at ?? ''))).slice(-SYNC_MAX_STORED);
    const userCount = merged.filter((m: any) => m.role === 'user').length;
    const flagsChange = !!p.handoff || !!p.lead_id || !!p.quote_no || (!!phone && !s.contact_id);
    if (fresh.length || flagsChange) {
      await c.query(
        `UPDATE chat_sessions SET messages=$2::jsonb, msg_count=$3, handoff = handoff OR $4, site_lead_ref=coalesce($5, site_lead_ref), site_quote_no=coalesce($6, site_quote_no),
                page_url=coalesce(page_url,$7), locale=coalesce(locale,$8),
                updated_at = CASE WHEN $9 THEN now() ELSE updated_at END WHERE id=$1`,
        [s.id, JSON.stringify(merged), userCount, !!p.handoff, p.lead_id ?? null, p.quote_no ?? null, pageUrl, p.locale ?? null, fresh.length > 0 || flagsChange],
      );
    }
    let contact = false;
    if (phone && !s.contact_id) {
      // Mevcut kişi mekanizması. Satır kilidi bu oturumun eşzamanlı ikinci kaydını engeller.
      const place = /gaziantep|şahinbey|şehitkamil|oğuzeli|nizip|islahiye/i.test(merged.map((m: any) => m.text).join(' ')) ? 'olcu_montaj' : null;
      const r = await intakeLead(ws, {
        name: 'Site ziyaretçisi', phone, channel: 'site_chat', category: place, externalId: `${PLISA_MSG_PREFIX}${p.conversation_id}`,
        message: `[Plisa V2] Müşteri sitedeki talep formunu doldurdu (aydınlatma onaylı)\nSite talep no: ${p.lead_id}${p.quote_no ? `\nTeklif no: ${p.quote_no}` : ''}\nTalep sitede açıldı; burada ikinci talep açılmaz.`,
      });
      await c.query(`UPDATE chat_sessions SET contact_id=$2, conversation_id=$3, consent_at=coalesce(consent_at, now()) WHERE id=$1`, [s.id, r.contactId, r.conversationId]);
      contact = true;
    }
    return { session_id: s.id, created, added: fresh.length, skipped: p.messages.length - fresh.length, contact };
  });
}

export type SyncResponse = { status: number; body: Record<string, unknown> };
/** Uçtan uca: ayar -> boyut -> imza -> JSON -> doğrulama -> yazım. */
export async function handlePlisaSync(raw: string, headers: { ts?: string; sig?: string }, cfg = plisaSyncConfig(), now = Date.now()): Promise<SyncResponse> {
  if (!cfg) return { status: 503, body: { ok: false, error: 'Aktarım kapalı.', code: 'kapali' } };
  if (raw.length > SYNC_MAX_BODY) return { status: 413, body: { ok: false, error: 'Gövde çok büyük.' } };
  const bad = verifySyncSignature(cfg.secret, headers.ts, headers.sig, raw, Math.floor(now / 1000));
  if (bad) return { status: 401, body: { ok: false, error: 'İmza geçersiz.', code: bad } };
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return { status: 400, body: { ok: false, error: 'Geçersiz JSON.' } }; }
  const parsed = SyncBody.safeParse(json);
  if (!parsed.success) return { status: 422, body: { ok: false, error: 'Geçersiz yük.', field: String(parsed.error.issues[0]?.path?.join('.') ?? '') } };
  const r = await applyPlisaSync(cfg.workspaceId, parsed.data, now);
  return { status: 200, body: { ok: true, ...r } };
}

export async function registerPlisaSync(app: FastifyInstance) {
  // Ham gövde gerekir (imza); JSON ayrıştırıcı yalnız bu kapsülde düz metin olarak değiştirilir.
  await app.register(async (inst) => {
    inst.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: SYNC_MAX_BODY }, (_req, body, done) => done(null, body));
    inst.post('/api/public/site-chat/sync', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
      const raw = typeof req.body === 'string' ? req.body : '';
      const h = (k: string) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; };
      try {
        const r = await handlePlisaSync(raw, { ts: h('x-rgn-timestamp'), sig: h('x-rgn-signature') });
        return reply.status(r.status).header('cache-control', 'no-store').send(r.body);
      } catch (e: any) {
        if (e instanceof HttpError) throw e;
        req.log?.error({ err: e?.message }, 'plisa sync');
        return reply.status(503).send({ ok: false, error: 'Geçici hata.', code: 'db' });
      }
    });
  });
}
