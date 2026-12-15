import { FastifyRequest } from 'fastify';
import { z } from 'zod';

// Doğrulama hata mesajları Türkçe
z.config(z.locales.tr());
import crypto from 'node:crypto';
import { one } from './db.js';
import { getSession, sha256 } from './auth.js';
import { can, Permission, Role } from './authz.js';
import { config } from './config.js';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR') {
    super(message);
  }
}
export const bad = (m: string) => new HttpError(400, m, 'BAD_REQUEST');
export const forbidden = (m = 'Bu işlem için yetkiniz yok.') => new HttpError(403, m, 'FORBIDDEN');
export const notFound = (m = 'Kayıt bulunamadı.') => new HttpError(404, m, 'NOT_FOUND');

export const COOKIE = 'rgn_session';

export type Ctx = { userId: string; email: string; name: string; timezone: string; isAdmin: boolean; workspaceId: string | null; role: Role | null; token: string; via: 'session' | 'api_key' };
export type WsCtx = Ctx & { workspaceId: string; role: Role };

/** Oturum çerezi VEYA API anahtarı (Authorization: Bearer rgn_...) ile kimlik doğrular. */
export async function auth(req: FastifyRequest): Promise<Ctx> {
  const authz = req.headers.authorization;
  if (authz?.startsWith('Bearer rgn_')) {
    const key = authz.slice(7);
    const k = await one<any>(
      `UPDATE api_keys k SET last_used_at=now() FROM users u WHERE k.key_hash=$1 AND k.revoked_at IS NULL AND u.id=k.user_id
       RETURNING k.workspace_id, k.user_id, u.email, u.name, u.timezone`,
      [sha256(key)],
    );
    if (!k) throw new HttpError(401, 'API anahtarı geçersiz veya iptal edilmiş.', 'UNAUTHENTICATED');
    const m = await one<{ role: Role }>('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2', [k.workspace_id, k.user_id]);
    if (!m) throw new HttpError(401, 'Anahtar sahibinin bu çalışma alanında üyeliği yok.', 'UNAUTHENTICATED');
    return { userId: k.user_id, email: k.email, name: k.name, timezone: k.timezone, isAdmin: false, workspaceId: k.workspace_id, role: m.role, token: '', via: 'api_key' };
  }
  const token = req.cookies[COOKIE];
  const s = await getSession(token);
  if (!s) throw new HttpError(401, 'Oturumunuz sona erdi. Lütfen tekrar giriş yapın.', 'UNAUTHENTICATED');
  let role: Role | null = null;
  let workspaceId = s.active_workspace_id;
  if (workspaceId) {
    const m = await one<{ role: Role }>('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2', [workspaceId, s.user_id]);
    if (!m) workspaceId = null;
    else role = m.role;
  }
  return { userId: s.user_id, email: s.email, name: s.name, timezone: s.timezone, isAdmin: s.is_platform_admin, workspaceId, role, token: token!, via: 'session' };
}

/** Aktif çalışma alanını ve izni zorunlu kılar. Çalışma alanı kimliği ASLA istek gövdesinden alınmaz. */
export async function wsAuth(req: FastifyRequest, perm: Permission): Promise<WsCtx> {
  const ctx = await auth(req);
  if (!ctx.workspaceId || !ctx.role) throw new HttpError(409, 'Önce bir çalışma alanı seçin veya oluşturun.', 'NO_WORKSPACE');
  if (!can(ctx.role, perm)) throw forbidden();
  return ctx as WsCtx;
}

const uuid = z.string().uuid();
export function idParam(req: FastifyRequest, key = 'id') {
  const r = uuid.safeParse((req.params as any)[key]);
  if (!r.success) throw notFound();
  return r.data;
}
export function optUuid(v: unknown) {
  return v == null || v === '' ? null : uuid.parse(v);
}

// ---- Gizli değer şifreleme (bağlantı tokenları) ----
function encKey() {
  const k = process.env.APP_ENCRYPTION_KEY;
  if (!k) {
    if (process.env.NODE_ENV === 'production') throw new Error('APP_ENCRYPTION_KEY tanımlı değil');
    return crypto.createHash('sha256').update('rgn-dev-only-key:' + config.databaseUrl).digest();
  }
  return Buffer.from(k, 'base64');
}
export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
export function decrypt(blob: string) {
  const [, iv, tag, data] = blob.split('.');
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}

export function verifyHmac(secret: string, body: string, signature: string | undefined) {
  if (!signature) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
