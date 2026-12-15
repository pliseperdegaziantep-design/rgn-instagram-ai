// E-posta gönderimi (SMTP; Gmail için uygulama şifresi). Gönderim kuyruktan yapılır, sonuç email_outbox'a yazılır.
import nodemailer from 'nodemailer';
import { q, one } from './db.js';
import { enqueue, registerJob, NonRetryableError } from './jobs.js';
import { getProductName } from './settings.js';

const env = process.env;
export const mailSettings = () => ({
  host: env.SMTP_HOST ?? 'smtp.gmail.com',
  port: Number(env.SMTP_PORT ?? 465),
  user: env.SMTP_USER ?? '',
  pass: env.SMTP_PASS ?? '',
  from: env.SMTP_FROM ?? env.SMTP_USER ?? '',
});
export function mailConfigured() {
  const s = mailSettings();
  return s.host === 'test' || !!(s.user && s.pass);
}

/** Testlerde gönderilen e-postalar burada toplanır (SMTP_HOST=test) */
export const sentForTests: any[] = [];
let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function transport() {
  const s = mailSettings();
  if (s.host === 'test') return nodemailer.createTransport({ jsonTransport: true });
  transporter ??= nodemailer.createTransport({ host: s.host, port: s.port, secure: s.port === 465, auth: { user: s.user, pass: s.pass } });
  return transporter;
}

export async function queueEmail(to: string, subject: string, body: string, workspaceId?: string | null) {
  const ok = mailConfigured();
  const r = await one<{ id: string }>(`INSERT INTO email_outbox(to_email,subject,body,status,workspace_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [
    to.toLowerCase(), subject, body, ok ? 'pending' : 'no_provider', workspaceId ?? null,
  ]);
  if (ok) await enqueue('send_email', { id: r!.id }, { workspaceId: workspaceId ?? undefined, key: `mail:${r!.id}`, maxAttempts: 5 });
  return { id: r!.id, status: ok ? 'pending' : 'no_provider' };
}

export async function sendNow(id: string) {
  const m = await one<any>(`SELECT * FROM email_outbox WHERE id=$1`, [id]);
  if (!m || m.status === 'sent') return;
  const s = mailSettings();
  try {
    const info = await transport().sendMail({ from: `"${await getProductName()}" <${s.from}>`, to: m.to_email, subject: m.subject, text: m.body });
    if (s.host === 'test') sentForTests.push({ to: m.to_email, subject: m.subject, body: m.body });
    await q(`UPDATE email_outbox SET status='sent', sent_at=now(), error=NULL, provider_message_id=$2 WHERE id=$1`, [id, info.messageId ?? null]);
  } catch (e: any) {
    const msg = String(e?.response ?? e?.message ?? e).slice(0, 300);
    const permanent = e?.responseCode && e.responseCode >= 500 && e.responseCode < 600 && e.responseCode !== 554 ? true : /Invalid login|Username and Password not accepted|535/i.test(msg);
    await q(`UPDATE email_outbox SET status=$2, error=$3 WHERE id=$1`, [id, permanent ? 'failed' : 'pending', permanent ? `Gönderilemedi: ${msg}` : msg]);
    if (permanent) throw new NonRetryableError(msg);
    throw e;
  }
}
registerJob('send_email', async (p) => {
  await sendNow(p.id);
});

/** Sağlayıcı sonradan bağlanırsa bekleyen e-postaları kuyruğa al */
export async function flushNoProvider() {
  if (!mailConfigured()) return 0;
  const rows = await q<any>(`UPDATE email_outbox SET status='pending' WHERE status='no_provider' AND created_at > now() - interval '1 day' RETURNING id, workspace_id`);
  for (const r of rows) await enqueue('send_email', { id: r.id }, { workspaceId: r.workspace_id ?? undefined, key: `mail:${r.id}` });
  return rows.length;
}
