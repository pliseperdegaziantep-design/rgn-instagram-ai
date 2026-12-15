import { queueEmail } from './mailer.js';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { q, one } from './db.js';
import { config } from './config.js';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string) {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const key = await scrypt(pw, Buffer.from(s, 'base64'), 64);
  const expected = Buffer.from(k, 'base64');
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
}

let _dummy: Promise<string> | null = null;
/** Var olmayan kullanıcı için karşılaştırılacak sabit özet (zamanlama eşitliği). */
export const dummyHash = () => (_dummy ??= hashPassword(crypto.randomBytes(16).toString('hex')));

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export async function createSession(userId: string, userAgent?: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ws = await one<{ workspace_id: string }>(
    'SELECT workspace_id FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1',
    [userId],
  );
  await q(
    `INSERT INTO sessions(id,user_id,active_workspace_id,expires_at,user_agent)
     VALUES ($1,$2,$3, now() + ($4 || ' days')::interval, $5)`,
    [sha256(token), userId, ws?.workspace_id ?? null, String(config.sessionDays), userAgent?.slice(0, 200) ?? null],
  );
  return token;
}

export async function getSession(token: string | undefined) {
  if (!token) return null;
  return one<{ session_id: string; user_id: string; active_workspace_id: string | null; email: string; name: string; timezone: string; is_platform_admin: boolean }>(
    `SELECT s.id session_id, s.user_id, s.active_workspace_id, u.email, u.name, u.timezone, u.is_platform_admin
       FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.id=$1 AND s.expires_at > now()`,
    [sha256(token)],
  );
}

export async function destroySession(token: string) {
  await q('DELETE FROM sessions WHERE id=$1', [sha256(token)]);
}

export async function createPasswordReset(email: string) {
  const user = await one<{ id: string }>('SELECT id FROM users WHERE email=$1', [email.toLowerCase()]);
  // Kullanıcı yoksa da aynı cevabı veririz (e-posta keşfini önlemek için).
  if (!user) return;
  const token = crypto.randomBytes(32).toString('base64url');
  await q(`INSERT INTO password_resets(id,user_id,expires_at) VALUES ($1,$2, now() + interval '1 hour')`, [sha256(token), user.id]);
  const link = `${config.appUrl}/app/#/sifre-yenile?token=${token}`;
  // E-posta sağlayıcısı yoksa outbox'ta 'no_provider' durumunda bekler; yönetim panelinden görülebilir.
  await queueEmail(email, 'Şifre sıfırlama', `Şifrenizi yenilemek için bağlantı (1 saat geçerli): ${link}\n\nBu isteği siz yapmadıysanız bu e-postayı yok sayın.`);
  return token; // yalnızca testlerde kullanılır; API cevabına konmaz
}

export async function consumePasswordReset(token: string, newPassword: string) {
  const r = await one<{ user_id: string }>(
    `UPDATE password_resets SET used_at=now() WHERE id=$1 AND used_at IS NULL AND expires_at>now() RETURNING user_id`,
    [sha256(token)],
  );
  if (!r) return false;
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await hashPassword(newPassword), r.user_id]);
  await q('DELETE FROM sessions WHERE user_id=$1', [r.user_id]); // tüm oturumları kapat
  return true;
}
