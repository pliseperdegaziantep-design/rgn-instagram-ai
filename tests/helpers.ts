import { buildApp } from '../server/app.js';
import { migrate, pool } from '../server/db.js';
import { drain } from '../server/jobs.js';

export async function freshApp() {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
  return buildApp();
}

export type App = Awaited<ReturnType<typeof buildApp>>;

export class Client {
  cookie = '';
  constructor(public app: App) {}
  async req(method: string, url: string, body?: any, extraHeaders: Record<string, string> = {}) {
    const res = await this.app.inject({
      method: method as any,
      url,
      payload: body,
      headers: { cookie: this.cookie, 'x-rgn': '1', ...(body && typeof body === 'object' && !Buffer.isBuffer(body) ? {} : {}), ...extraHeaders },
    });
    const sc = res.headers['set-cookie'];
    if (sc) {
      const m = String(Array.isArray(sc) ? sc[0] : sc).match(/rgn_session=([^;]*)/);
      if (m) this.cookie = m[1] ? `rgn_session=${m[1]}` : '';
    }
    let json: any = null;
    try { json = res.json(); } catch {}
    return { status: res.statusCode, json, res };
  }
  get(u: string) { return this.req('GET', u); }
  post(u: string, b: any = {}) { return this.req('POST', u, b); }
  patch(u: string, b: any) { return this.req('PATCH', u, b); }
  put(u: string, b: any) { return this.req('PUT', u, b); }
  del(u: string) { return this.req('DELETE', u); }
}

export async function signup(app: App, email: string, wsName?: string) {
  const c = new Client(app);
  const r = await c.post('/api/auth/register', { name: 'Test Kullanıcı', email, password: 'GucluSifre123' });
  if (r.status !== 200) throw new Error('register failed ' + JSON.stringify(r.json));
  let wsId: string | null = null;
  if (wsName) wsId = (await c.post('/api/workspaces', { name: wsName })).json.id;
  return { c, wsId };
}

export function multipart(fields: Record<string, string>, file: { name: string; content: Buffer | string; type: string }) {
  const boundary = '----rgn' + Math.random().toString(16).slice(2);
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
  parts.push(Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content));
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

export { drain, pool };
