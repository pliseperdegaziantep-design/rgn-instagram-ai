import { answerNote } from './learning.js';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one, tx } from './db.js';
import { config } from './config.js';
import { registerSalesBot } from './salesbot.js';
import { registerSiteLeads } from './sitelead.js';
import { registerSiteChatInbox } from './sitechatinbox.js';
import { registerPlisaSync } from './plisasync.js';
import { hashPassword, verifyPassword, createSession, getSession, destroySession, createPasswordReset, consumePasswordReset, sha256, dummyHash } from './auth.js';
import { can, Role, permissionsFor, ROLE_LABELS } from './authz.js';
import { HttpError, bad, forbidden, notFound, COOKIE, Ctx, auth, wsAuth, idParam } from './http.js';
import { registerModules, ensurePipeline } from './modules.js';
import { emit } from './automations.js';
import { dbState } from './dbstate.js';
import { extFromName, indexSource, knowledgeWarnings } from './knowledge.js';
import { enqueue, registerJob } from './jobs.js';
import { runTask } from './ai/tasks.js';
import { AGENTS, FORMAT_LABELS } from './ai/agents.js';
import { aiStatus } from './ai/provider.js';
import { getProductName, setProductName, audit } from './settings.js';

registerJob('index_source', async (p) => indexSource(p.sourceId));
registerJob('run_task', async (p) => runTask(p.taskId));

declare module 'fastify' {
  interface FastifyRequest {
    ctx?: Ctx;
  }
}

export async function buildApp(opts: { logger?: boolean; serveWeb?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ? { redact: ['req.headers.cookie', 'req.headers.authorization'] } : false, bodyLimit: 1_000_000, trustProxy: ((_addr: string, hop: number) => hop < config.trustProxyHops) as (a: string, i: number) => boolean });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 } });
  // Genel istek sınırı (IP başına dakikada); hassas uçların kendi, daha sıkı sınırları var.
  await app.register(rateLimit, { global: true, max: config.globalRateLimit, timeWindow: '1 minute', allowList: (req) => req.url === '/api/health' });

  // Güvenlik başlıkları: tıklama hırsızlığı, MIME tahmini, karışık içerik ve betik enjeksiyonuna karşı
  const CSP = [
    "default-src 'self'",
    "script-src 'self' 'sha256-ZJuo3hXW6NQzFDRZExYEDdSZl21S6HjEekw7ZIcO3zY='", // tema betiği (web/index.html) için özet
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    if (config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (req.url.startsWith('/api/') || req.url.startsWith('/mcp')) {
      reply.header('Cache-Control', 'no-store');
      reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    } else if (req.url.startsWith('/wa-signup')) {
      // WhatsApp Embedded Signup: Facebook SDK ve açılır pencere iletişimi yalnızca bu sayfada serbest
      reply.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self' https://connect.facebook.net; connect-src 'self' https://*.facebook.com https://*.facebook.net; frame-src https://*.facebook.com https://*.facebook.net; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    } else {
      reply.header('Content-Security-Policy', CSP);
    }
    reply.removeHeader('X-Powered-By');
    return payload;
  });
  await fsp.mkdir(config.storageDir, { recursive: true });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, code: err.code });
    if (err instanceof z.ZodError) return reply.status(400).send({ error: 'Form alanlarını kontrol edin.', code: 'VALIDATION', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    if (err.statusCode === 429) return reply.status(429).send({ error: 'Çok fazla deneme. Biraz bekleyip tekrar deneyin.', code: 'RATE_LIMIT' });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: `Dosya ${config.maxUploadMb} MB sınırını aşıyor.`, code: 'TOO_LARGE' });
    req.log?.error(err);
    if (!opts.logger) console.error(err);
    // İç hata ayrıntısı istemciye gönderilmez
    reply.status(500).send({ error: 'Beklenmeyen bir hata oluştu. İşleminiz kaydedilmediyse tekrar deneyin.', code: 'INTERNAL', ref: crypto.randomUUID().slice(0, 8) });
  });

  // Veritabanı henüz bağlı değilse anlaşılır bir durum döndür
  app.addHook('onRequest', async (req, reply) => {
    if (!dbState.ready && (req.url.startsWith('/api/') || req.url.startsWith('/mcp'))) {
      // Sunucu yeni uyandıysa (barındırma süreçleri soğuk başlar) bağlantının kurulmasını kısa süre bekle
      for (let i = 0; i < 40 && !dbState.ready && !dbState.error; i++) await new Promise((r) => setTimeout(r, 250));
      if (dbState.ready) return;
      if (req.url === '/api/health') return reply.status(503).send({ ok: false, db: false });
      return reply.status(503).send({ error: dbState.error ? 'Veritabanına şu an bağlanılamıyor. Birkaç saniye sonra tekrar deneyin.' : 'Sistem başlıyor, birkaç saniye sonra tekrar deneyin.', code: 'DB_NOT_READY' });
    }
  });

  // CSRF: değişiklik yapan isteklerde özel başlık zorunlu (SameSite=Lax çerez + başlık)
  app.addHook('onRequest', async (req) => {
    const exempt = req.url.startsWith('/api/public/') || req.url.startsWith('/api/webhooks/') || (req.headers.authorization?.startsWith('Bearer rgn_') && !req.headers.cookie);
    if (req.url.startsWith('/api/') && !exempt && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-rgn'] !== '1') {
      throw new HttpError(403, 'Geçersiz istek kaynağı.', 'CSRF');
    }
  });

  // ---------- yardımcılar ----------
  const setCookie = (reply: FastifyReply, token: string) =>
    reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/', maxAge: config.sessionDays * 86400 });

  // ---------- genel ----------
  app.get('/api/health', async () => {
    await q('SELECT 1');
    return { ok: true };
  });

  app.get('/api/public/config', async () => ({
    productName: await getProductName(),
    ai: aiStatus(),
    maxUploadMb: config.maxUploadMb,
    registrationOpen: config.registrationOpen || !(await one('SELECT 1 FROM users LIMIT 1')),
    siteEnabled: config.siteEnabled,
  }));

  // ---------- kimlik ----------
  const authLimit = { config: { rateLimit: { max: config.authRateLimit, timeWindow: '10 minutes' } } };

  app.post('/api/auth/register', authLimit, async (req, reply) => {
    const b = z
      .object({ name: z.string().trim().min(2, 'Ad en az 2 karakter olmalı').max(100), email: z.string().trim().toLowerCase().email('Geçerli bir e-posta girin'), password: z.string().min(8, 'Şifre en az 8 karakter olmalı').max(200), invite_token: z.string().max(200).optional() })
      .parse(req.body);
    if (!config.registrationOpen && (await one('SELECT 1 FROM users LIMIT 1'))) {
      // Kapalı kayıt: yalnızca bu e-postaya gönderilmiş geçerli bir davetle
      const inv = b.invite_token ? await one<any>(`SELECT email FROM invitations WHERE id=$1 AND accepted_at IS NULL AND expires_at > now()`, [sha256(b.invite_token)]) : null;
      if (!inv || inv.email !== b.email) throw new HttpError(403, 'Kayıt yalnızca davetle yapılabilir. Yöneticinizden davet bağlantısı isteyin.', 'REGISTRATION_CLOSED');
    }
    const exists = await one('SELECT 1 FROM users WHERE email=$1', [b.email]);
    if (exists) throw new HttpError(409, 'Bu e-posta ile kayıtlı bir hesap var. Giriş yapın veya şifrenizi sıfırlayın.', 'EMAIL_TAKEN');
    const firstUser = !(await one('SELECT 1 FROM users LIMIT 1'));
    const u = await one<{ id: string }>(
      'INSERT INTO users(email,name,password_hash,is_platform_admin) VALUES ($1,$2,$3,$4) RETURNING id',
      [b.email, b.name, await hashPassword(b.password), firstUser && process.env.FIRST_USER_IS_ADMIN !== 'false'],
    );
    await audit({ userId: u!.id, action: 'user.register', ip: req.ip });
    setCookie(reply, await createSession(u!.id, req.headers['user-agent']));
    return { ok: true };
  });

  app.post('/api/auth/login', authLimit, async (req, reply) => {
    const b = z.object({ email: z.string().trim().toLowerCase(), password: z.string() }).parse(req.body);
    // Hesap başına kilit: aynı e-postaya 15 dakikada çok sayıda hatalı deneme (IP değiştirilse bile)
    const fails = await one<any>(`SELECT count(*)::int AS n FROM audit_events WHERE action='user.login_failed' AND meta->>'email'=$1 AND created_at > now() - interval '15 minutes'`, [b.email]);
    if ((fails?.n ?? 0) >= config.loginLockAttempts) throw new HttpError(429, 'Bu hesap için çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar deneyin veya şifrenizi sıfırlayın.', 'ACCOUNT_LOCKED');
    const u = await one<any>('SELECT id,password_hash FROM users WHERE email=$1', [b.email]);
    // Kullanıcı yoksa da aynı sürede yanıt ver (e-posta varlığını zamanlamadan sızdırmamak için)
    const ok = await verifyPassword(b.password, u?.password_hash ?? (await dummyHash()));
    if (!u || !ok) {
      await audit({ action: 'user.login_failed', meta: { email: b.email }, ip: req.ip });
      throw new HttpError(401, 'E-posta veya şifre hatalı.', 'BAD_CREDENTIALS');
    }
    await audit({ userId: u.id, action: 'user.login', ip: req.ip });
    // Oturum sabitlemeye karşı: eski çerezdeki oturumu kapat, yenisini ver
    if (req.cookies[COOKIE]) await destroySession(req.cookies[COOKIE]!);
    setCookie(reply, await createSession(u.id, req.headers['user-agent']));
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) await destroySession(t);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/forgot', authLimit, async (req) => {
    const b = z.object({ email: z.string().trim().toLowerCase().email('Geçerli bir e-posta girin') }).parse(req.body);
    await createPasswordReset(b.email);
    return { ok: true, message: 'Bu e-posta kayıtlıysa sıfırlama bağlantısı gönderildi.' };
  });

  app.post('/api/auth/reset', authLimit, async (req) => {
    const b = z.object({ token: z.string().min(10), password: z.string().min(8, 'Şifre en az 8 karakter olmalı').max(200) }).parse(req.body);
    if (!(await consumePasswordReset(b.token, b.password))) throw bad('Bağlantı geçersiz veya süresi dolmuş. Yeni bir sıfırlama isteyin.');
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const ctx = await auth(req);
    const workspaces = await q(
      `SELECT w.id, w.name, w.industry, m.role, w.onboarding_step, w.is_test_data FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 ORDER BY w.name`,
      [ctx.userId],
    );
    return {
      user: { id: ctx.userId, email: ctx.email, name: ctx.name, timezone: ctx.timezone, isPlatformAdmin: ctx.isAdmin },
      workspaces,
      activeWorkspaceId: ctx.workspaceId,
      role: ctx.role,
      roleLabel: ctx.role ? ROLE_LABELS[ctx.role] : null,
      permissions: ctx.role ? permissionsFor(ctx.role) : [],
    };
  });

  app.patch('/api/auth/me', async (req) => {
    const ctx = await auth(req);
    const b = z.object({ name: z.string().trim().min(2).max(100).optional(), timezone: z.string().max(64).optional() }).parse(req.body);
    if (b.timezone) {
      try {
        new Intl.DateTimeFormat('tr', { timeZone: b.timezone });
      } catch {
        throw bad('Geçersiz saat dilimi.');
      }
    }
    await q('UPDATE users SET name=coalesce($2,name), timezone=coalesce($3,timezone) WHERE id=$1', [ctx.userId, b.name ?? null, b.timezone ?? null]);
    return { ok: true };
  });

  // ---------- çalışma alanları ----------
  app.post('/api/workspaces', async (req) => {
    const ctx = await auth(req);
    const b = z
      .object({ name: z.string().trim().min(2, 'Marka adı en az 2 karakter').max(120), industry: z.string().trim().max(120).optional(), organizationName: z.string().trim().max(120).optional() })
      .parse(req.body);
    const id = await tx(async (c) => {
      // Kullanıcının sahibi olduğu bir kuruluş varsa onu kullan
      const org =
        (await c.query(`SELECT w.organization_id id FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.role='owner' LIMIT 1`, [ctx.userId])).rows[0] ??
        (await c.query('INSERT INTO organizations(name) VALUES ($1) RETURNING id', [b.organizationName || b.name])).rows[0];
      const ws = (await c.query('INSERT INTO workspaces(organization_id,name,industry,onboarding_step) VALUES ($1,$2,$3,1) RETURNING id', [org.id, b.name, b.industry ?? null])).rows[0];
      await c.query(`INSERT INTO memberships(workspace_id,user_id,role) VALUES ($1,$2,'owner')`, [ws.id, ctx.userId]);
      await c.query('UPDATE sessions SET active_workspace_id=$2 WHERE user_id=$1 AND id=encode(sha256(convert_to($3,\'UTF8\')),\'hex\')', [ctx.userId, ws.id, ctx.token]);
      return ws.id;
    });
    await ensurePipeline(id);
    await audit({ workspaceId: id, userId: ctx.userId, action: 'workspace.create', targetId: id });
    return { id };
  });

  app.post('/api/workspaces/:id/activate', async (req) => {
    const ctx = await auth(req);
    const id = idParam(req);
    const m = await one('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2', [id, ctx.userId]);
    if (!m) throw notFound('Çalışma alanı bulunamadı.'); // var olsa bile üye değilse "yok" de
    await q(`UPDATE sessions SET active_workspace_id=$2 WHERE id=encode(sha256(convert_to($1,'UTF8')),'hex')`, [ctx.token, id]);
    return { ok: true };
  });

  app.get('/api/ws', async (req) => {
    const ctx = await wsAuth(req, 'workspace.read');
    return one('SELECT id,name,industry,brand_description,tone_of_voice,target_audience,timezone,onboarding_step,monthly_token_limit,monthly_cost_limit_usd,max_concurrent_tasks,is_test_data FROM workspaces WHERE id=$1', [ctx.workspaceId]);
  });

  app.patch('/api/ws', async (req) => {
    const ctx = await wsAuth(req, 'workspace.update');
    const b = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        industry: z.string().trim().max(120).nullable().optional(),
        brand_description: z.string().trim().max(5000).nullable().optional(),
        tone_of_voice: z.string().trim().max(2000).nullable().optional(),
        target_audience: z.string().trim().max(2000).nullable().optional(),
        timezone: z.string().max(64).optional(),
        onboarding_step: z.number().int().min(0).max(9).optional(),
      })
      .parse(req.body);
    const sets: string[] = [];
    const vals: any[] = [ctx.workspaceId];
    for (const [k, v] of Object.entries(b)) {
      if (v === undefined) continue;
      vals.push(v);
      sets.push(`${k}=$${vals.length}`); // anahtarlar zod şemasından gelir, kullanıcıdan değil
    }
    if (sets.length) await q(`UPDATE workspaces SET ${sets.join(',')} WHERE id=$1`, vals);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'workspace.update', meta: { fields: Object.keys(b) } });
    return { ok: true };
  });

  // ---------- ekip ----------
  app.get('/api/ws/members', async (req) => {
    const ctx = await wsAuth(req, 'workspace.read');
    return q(`SELECT u.id, u.name, u.email, m.role, m.created_at FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY m.created_at`, [ctx.workspaceId]);
  });

  const roleEnum = z.enum(['owner', 'admin', 'editor', 'agent', 'viewer']);
  app.post('/api/ws/members', async (req) => {
    const ctx = await wsAuth(req, 'members.manage');
    const b = z.object({ email: z.string().trim().toLowerCase().email(), role: roleEnum }).parse(req.body);
    if (b.role === 'owner' && ctx.role !== 'owner') throw forbidden('Sahip rolünü yalnızca sahip atayabilir.');
    const u = await one<{ id: string }>('SELECT id FROM users WHERE email=$1', [b.email]);
    if (!u) throw bad('Bu e-posta ile kayıtlı kullanıcı yok. Kişiden önce kayıt olmasını isteyin (e-posta daveti Aşama 3).');
    await q('INSERT INTO memberships(workspace_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT (workspace_id,user_id) DO UPDATE SET role=EXCLUDED.role', [ctx.workspaceId, u.id, b.role]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'member.add', targetId: u.id, meta: { role: b.role } });
    return { ok: true };
  });

  app.delete('/api/ws/members/:id', async (req) => {
    const ctx = await wsAuth(req, 'members.manage');
    const id = idParam(req);
    const target = await one<{ role: Role }>('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2', [ctx.workspaceId, id]);
    if (!target) throw notFound();
    if (target.role === 'owner') {
      const owners = await one<{ n: number }>(`SELECT count(*)::int n FROM memberships WHERE workspace_id=$1 AND role='owner'`, [ctx.workspaceId]);
      if (ctx.role !== 'owner' || owners!.n <= 1) throw forbidden('Son sahip kaldırılamaz.');
    }
    await q('DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2', [ctx.workspaceId, id]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'member.remove', targetId: id });
    return { ok: true };
  });

  // ---------- marka hafızası ----------
  const kindEnum = z.enum(['note', 'faq', 'price_list', 'campaign', 'policy', 'catalog', 'approved_reply', 'web', 'file']);
  const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();

  app.get('/api/ws/knowledge', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.read');
    const sources = await q(
      `SELECT s.id,s.title,s.kind,s.file_name,s.mime_type,s.version,s.valid_from,s.valid_until,s.status,s.error,s.created_at,s.updated_at,
              (SELECT count(*)::int FROM knowledge_chunks c WHERE c.source_id=s.id) chunk_count
         FROM knowledge_sources s WHERE s.workspace_id=$1 ORDER BY s.updated_at DESC`,
      [ctx.workspaceId],
    );
    return { sources, warnings: await knowledgeWarnings(ctx.workspaceId) };
  });

  app.get('/api/ws/knowledge/:id', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.read');
    const id = idParam(req);
    const s = await one<any>(`SELECT id,title,kind,file_name,version,valid_from,valid_until,status,error,raw_text,created_at,updated_at FROM knowledge_sources WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId]);
    if (!s) throw notFound();
    const chunks = await q<any>('SELECT id,idx,section,content,source_version FROM knowledge_chunks WHERE source_id=$1 AND workspace_id=$2 ORDER BY idx', [id, ctx.workspaceId]);
    const { sentMap } = await import('./kbstudio.js');
    return { ...s, chunks, sent: await sentMap(ctx.workspaceId, chunks.map((c) => String(c.id))).catch(() => ({})) };
  });

  app.post('/api/ws/knowledge/text', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const b = z
      .object({ title: z.string().trim().min(2, 'Başlık gerekli').max(200), kind: kindEnum.default('note'), text: z.string().trim().min(10, 'İçerik en az 10 karakter olmalı').max(200000), valid_from: dateStr, valid_until: dateStr })
      .parse(req.body);
    const s = await one<{ id: string }>(
      `INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,valid_from,valid_until,created_by,mime_type) VALUES ($1,$2,$3,$4,$5,$6,$7,'text/plain') RETURNING id`,
      [ctx.workspaceId, b.title, b.kind, b.text, b.valid_from ?? null, b.valid_until ?? null, ctx.userId],
    );
    await enqueue('index_source', { sourceId: s!.id }, { workspaceId: ctx.workspaceId, key: `index:${s!.id}:1` });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'knowledge.create', targetId: s!.id });
    return { id: s!.id };
  });

  app.post('/api/ws/knowledge/upload', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const file = await req.file();
    if (!file) throw bad('Dosya seçilmedi.');
    const ext = extFromName(file.filename);
    if (!ext) throw bad('Desteklenen türler: PDF, DOCX, CSV, TXT, MD.');
    const buf = await file.toBuffer();
    // İçerik imzası kontrolü (uzantı sahteciliğine karşı)
    if (ext === 'pdf' && buf.subarray(0, 4).toString() !== '%PDF') throw bad('Dosya geçerli bir PDF değil.');
    if (ext === 'docx' && !(buf[0] === 0x50 && buf[1] === 0x4b)) throw bad('Dosya geçerli bir DOCX değil.');
    const fields: any = Object.fromEntries(Object.entries(file.fields).map(([k, v]: any) => [k, v?.value]));
    const meta = z.object({ title: z.string().trim().max(200).optional(), kind: kindEnum.default('file'), valid_from: dateStr, valid_until: dateStr }).parse({
      title: fields.title || undefined,
      kind: fields.kind || undefined,
      valid_from: fields.valid_from || null,
      valid_until: fields.valid_until || null,
    });
    // Depolama anahtarı çalışma alanı klasörü altında, rastgele isimle; kullanıcı dosya adı yol olarak kullanılmaz.
    const key = path.join(ctx.workspaceId, `${crypto.randomUUID()}.${ext}`);
    await fsp.mkdir(path.join(config.storageDir, ctx.workspaceId), { recursive: true });
    await fsp.writeFile(path.join(config.storageDir, key), buf);
    const s = await one<{ id: string }>(
      `INSERT INTO knowledge_sources(workspace_id,title,kind,file_name,mime_type,storage_key,valid_from,valid_until,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [ctx.workspaceId, meta.title || file.filename, meta.kind, path.basename(file.filename).slice(0, 200), file.mimetype, key, meta.valid_from ?? null, meta.valid_until ?? null, ctx.userId],
    );
    await enqueue('index_source', { sourceId: s!.id }, { workspaceId: ctx.workspaceId, key: `index:${s!.id}:1` });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'knowledge.upload', targetId: s!.id, meta: { file: file.filename } });
    return { id: s!.id };
  });

  app.put('/api/ws/knowledge/:id', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const id = idParam(req);
    const b = z.object({ title: z.string().trim().min(2).max(200).optional(), text: z.string().trim().min(10).max(200000).optional(), valid_from: dateStr, valid_until: dateStr }).parse(req.body);
    const s = await one<any>('SELECT id,storage_key,version FROM knowledge_sources WHERE id=$1 AND workspace_id=$2', [id, ctx.workspaceId]);
    if (!s) throw notFound();
    if (b.text && s.storage_key) throw bad('Dosya kaynaklarının metni düzenlenemez; yeni sürüm dosyası yükleyin.');
    const r = await one<{ version: number }>(
      `UPDATE knowledge_sources SET title=coalesce($3,title), raw_text=coalesce($4,raw_text),
              valid_from=CASE WHEN $7 THEN $5::date ELSE valid_from END, valid_until=CASE WHEN $8 THEN $6::date ELSE valid_until END,
              version=version+1, status='queued', updated_at=now()
        WHERE id=$1 AND workspace_id=$2 RETURNING version`,
      [id, ctx.workspaceId, b.title ?? null, b.text ?? null, b.valid_from ?? null, b.valid_until ?? null, b.valid_from !== undefined, b.valid_until !== undefined],
    );
    // Eski sürümün bölümleri yeniden indekslenene kadar cevaplarda kullanılmaz (status=queued filtrelenir)
    await enqueue('index_source', { sourceId: id }, { workspaceId: ctx.workspaceId, key: `index:${id}:${r!.version}` });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'knowledge.update', targetId: id, meta: { version: r!.version } });
    return { ok: true, version: r!.version };
  });

  app.post('/api/ws/knowledge/:id/reprocess', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const id = idParam(req);
    const s = await one<any>(`UPDATE knowledge_sources SET status='queued' WHERE id=$1 AND workspace_id=$2 RETURNING version`, [id, ctx.workspaceId]);
    if (!s) throw notFound();
    await enqueue('index_source', { sourceId: id }, { workspaceId: ctx.workspaceId, key: `index:${id}:${s.version}:${Date.now()}` });
    return { ok: true };
  });

  app.delete('/api/ws/knowledge/:id', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.write');
    const id = idParam(req);
    const s = await one<any>('DELETE FROM knowledge_sources WHERE id=$1 AND workspace_id=$2 RETURNING storage_key', [id, ctx.workspaceId]);
    if (!s) throw notFound();
    if (s.storage_key) await fsp.rm(path.join(config.storageDir, s.storage_key), { force: true });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'knowledge.delete', targetId: id });
    return { ok: true };
  });

  // ---------- doğrulanmış bilgiler ----------
  app.get('/api/ws/facts', async (req) => {
    const ctx = await wsAuth(req, 'knowledge.read');
    return q(`SELECT f.*, u.name verified_by_name FROM verified_facts f LEFT JOIN users u ON u.id=f.verified_by WHERE f.workspace_id=$1 ORDER BY category,label`, [ctx.workspaceId]);
  });

  app.post('/api/ws/facts', async (req) => {
    const ctx = await wsAuth(req, 'facts.write');
    const b = z
      .object({ category: z.enum(['price', 'delivery', 'warranty', 'contact', 'stock', 'campaign', 'other']), label: z.string().trim().min(2).max(200), value: z.string().trim().min(1).max(1000), unit: z.string().trim().max(50).nullable().optional(), valid_until: dateStr })
      .parse(req.body);
    const r = await one<{ id: string }>(
      `INSERT INTO verified_facts(workspace_id,category,label,value,unit,valid_until,verified_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.workspaceId, b.category, b.label, b.value, b.unit ?? null, b.valid_until ?? null, ctx.userId],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'fact.create', targetId: r!.id, meta: { label: b.label } });
    return { id: r!.id };
  });

  app.delete('/api/ws/facts/:id', async (req) => {
    const ctx = await wsAuth(req, 'facts.write');
    const id = idParam(req);
    const r = await one('DELETE FROM verified_facts WHERE id=$1 AND workspace_id=$2 RETURNING id', [id, ctx.workspaceId]);
    if (!r) throw notFound();
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'fact.delete', targetId: id });
    return { ok: true };
  });

  // ---------- yapay zekâ ekibi & görevler ----------
  app.get('/api/agents', async () => ({ agents: AGENTS, formats: FORMAT_LABELS, ai: aiStatus() }));

  app.get('/api/ws/tasks', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    return q(
      `SELECT id,agent_role,goal,status,stage,error,content_item_id,input_tokens,output_tokens,cost_usd,steps,provider,model,created_at,started_at,finished_at,
              jsonb_array_length(sources_used) source_count
         FROM tasks WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100`,
      [ctx.workspaceId],
    );
  });

  app.get('/api/ws/tasks/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const t = await one('SELECT * FROM tasks WHERE id=$1 AND workspace_id=$2', [idParam(req), ctx.workspaceId]);
    if (!t) throw notFound();
    return t;
  });

  app.post('/api/ws/tasks', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const ctx = await wsAuth(req, 'tasks.run');
    const b = z
      .object({
        agent_role: z.enum(Object.keys(AGENTS) as [string, ...string[]]),
        goal: z.string().trim().min(5, 'Talebi biraz daha açık yazın').max(2000),
        format: z.enum(Object.keys(FORMAT_LABELS) as [string, ...string[]]),
        channel: z.string().trim().max(50).optional(),
        audience: z.string().trim().max(300).optional(),
        cta: z.string().trim().max(200).optional(),
        variations: z.number().int().min(1).max(5).optional(),
        topic: z.string().trim().max(300).optional(),
      })
      .parse(req.body);
    const agent = AGENTS[b.agent_role as keyof typeof AGENTS];
    if (agent.phase > 2) throw bad(`${agent.name} rolü sonraki aşamada etkinleşecek.`);
    if (!agent.formats.includes(b.format)) throw bad(`${agent.name} bu formatı üretmez. Uygun formatlar: ${agent.formats.map((f) => FORMAT_LABELS[f]).join(', ')}`);
    const t = await one<{ id: string }>(`INSERT INTO tasks(workspace_id,created_by,agent_role,goal,input,stage) VALUES ($1,$2,$3,$4,$5,'Sırada') RETURNING id`, [
      ctx.workspaceId, ctx.userId, b.agent_role, b.goal, JSON.stringify(b),
    ]);
    await enqueue('run_task', { taskId: t!.id }, { workspaceId: ctx.workspaceId, key: `task:${t!.id}:0`, maxAttempts: 8 });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'task.create', targetId: t!.id });
    return { id: t!.id, ai: aiStatus() };
  });

  app.post('/api/ws/tasks/:id/cancel', async (req) => {
    const ctx = await wsAuth(req, 'tasks.run');
    const r = await one(`UPDATE tasks SET status='cancelled', stage='İptal edildi', finished_at=now() WHERE id=$1 AND workspace_id=$2 AND status IN ('queued','running') RETURNING id`, [idParam(req), ctx.workspaceId]);
    if (!r) throw bad('Bu görev iptal edilebilir durumda değil.');
    return { ok: true };
  });

  app.post('/api/ws/tasks/:id/retry', async (req) => {
    const ctx = await wsAuth(req, 'tasks.run');
    const id = idParam(req);
    const r = await one(`UPDATE tasks SET status='queued', stage='Sırada', error=NULL, finished_at=NULL WHERE id=$1 AND workspace_id=$2 AND status IN ('failed','blocked','cancelled') RETURNING id`, [id, ctx.workspaceId]);
    if (!r) throw bad('Yalnızca başarısız, engellenmiş veya iptal edilmiş görevler yeniden denenebilir.');
    await enqueue('run_task', { taskId: id }, { workspaceId: ctx.workspaceId, key: `task:${id}:${Date.now()}`, maxAttempts: 8 });
    return { ok: true };
  });

  // ---------- içerik stüdyosu ----------
  app.get('/api/ws/content', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const qs = z.object({ status: z.string().optional(), studio: z.string().optional() }).parse(req.query);
    // studio=1: içerik stüdyosu yalnızca senaryolu videoları gösterir (yorum yanıtı, rapor, otomatik paylaşım taslağı karışmaz)
    return q(
      `SELECT c.id,c.title,c.format,c.channel,c.status,c.goal,c.cta,c.scheduled_at,c.current_version,c.updated_at,c.created_at,u.name assignee_name,
              (c.video_key IS NOT NULL OR cardinality(coalesce(c.media_keys,'{}')) > 0) has_media, (c.seo->'platforms') IS NOT NULL has_seo, c.trial, c.trial_round, c.trial_status, c.trial_result, c.ab_role,
              (SELECT json_build_object('id',b.id,'has_media',b.video_key IS NOT NULL,'status',b.status,'trial_status',b.trial_status,'trial_result',b.trial_result,'scheduled_at',b.scheduled_at) FROM content_items b WHERE b.ab_parent_id=c.id AND b.ab_role='B' LIMIT 1) b
         FROM content_items c LEFT JOIN users u ON u.id=c.assignee_id WHERE c.workspace_id=$1 AND ($2::text IS NULL OR c.status=$2)
          AND (NOT $3::boolean OR (c.format = 'reels_script' AND c.ab_parent_id IS NULL))
        ORDER BY ${qs.studio ? 'c.scheduled_at IS NULL, c.scheduled_at DESC, c.updated_at DESC' : 'c.updated_at DESC'} LIMIT 200`,
      [ctx.workspaceId, qs.status ?? null, !!qs.studio],
    );
  });

  app.get('/api/ws/content/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const id = idParam(req);
    const c = await one(`SELECT c.*, (SELECT json_build_object('id',b.id,'has_media',b.video_key IS NOT NULL,'status',b.status,'trial_status',b.trial_status,'trial_result',b.trial_result,'scheduled_at',b.scheduled_at) FROM content_items b WHERE b.ab_parent_id=c.id AND b.ab_role='B' LIMIT 1) b FROM content_items c WHERE c.id=$1 AND c.workspace_id=$2`, [id, ctx.workspaceId]);
    if (!c) throw notFound();
    const versions = await q(`SELECT v.version,v.title,v.created_at,u.name edited_by_name FROM content_versions v LEFT JOIN users u ON u.id=v.edited_by WHERE v.content_item_id=$1 AND v.workspace_id=$2 ORDER BY v.version DESC`, [id, ctx.workspaceId]);
    return { ...c, versions };
  });

  app.get('/api/ws/content/:id/versions/:v', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const v = z.coerce.number().int().parse((req.params as any).v);
    const r = await one('SELECT version,title,body,created_at FROM content_versions WHERE content_item_id=$1 AND workspace_id=$2 AND version=$3', [idParam(req), ctx.workspaceId, v]);
    if (!r) throw notFound();
    return r;
  });

  app.patch('/api/ws/content/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z
      .object({ title: z.string().trim().min(1).max(300).optional(), body: z.string().min(1).max(20000).optional(), cta: z.string().max(300).optional(), channel: z.string().max(50).nullable().optional(), expected_version: z.number().int().optional() })
      .parse(req.body);
    const r = await tx(async (c) => {
      const cur = (await c.query('SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2 FOR UPDATE', [id, ctx.workspaceId])).rows[0];
      if (!cur) throw notFound();
      if (b.expected_version && b.expected_version !== cur.current_version)
        throw new HttpError(409, 'Bu içerik siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.', 'VERSION_CONFLICT');
      if (['approved', 'scheduled', 'published'].includes(cur.status) && (b.body || b.title)) {
        // Onaylı içerik değişirse yeniden onaya döner
        cur.status = 'review';
      }
      const changed = (b.title && b.title !== cur.title) || (b.body && b.body !== cur.body);
      const nv = changed ? cur.current_version + 1 : cur.current_version;
      await c.query(`UPDATE content_items SET title=$3, body=$4, cta=coalesce($5,cta), channel=CASE WHEN $8 THEN $6 ELSE channel END, current_version=$7, status=$9, updated_at=now() WHERE id=$1 AND workspace_id=$2`, [
        id, ctx.workspaceId, b.title ?? cur.title, b.body ?? cur.body, b.cta ?? null, b.channel ?? null, nv, b.channel !== undefined, cur.status,
      ]);
      if (changed) await c.query('INSERT INTO content_versions(workspace_id,content_item_id,version,title,body,edited_by) VALUES ($1,$2,$3,$4,$5,$6)', [ctx.workspaceId, id, nv, b.title ?? cur.title, b.body ?? cur.body, ctx.userId]);
      return { version: nv, status: cur.status };
    });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'content.update', targetId: id, meta: r });
    return { ok: true, ...r };
  });

  const TRANSITIONS: Record<string, string[]> = {
    draft: ['review'],
    review: ['draft', 'approved'],
    approved: ['review', 'scheduled', 'draft'],
    scheduled: ['approved', 'published', 'failed'],
    failed: ['draft', 'scheduled'],
    published: [],
  };

  app.post('/api/ws/content/:id/status', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z.object({ status: z.enum(['draft', 'review', 'approved', 'scheduled', 'published', 'failed']), scheduled_at: z.string().datetime({ offset: true }).optional(), manual: z.boolean().optional() }).parse(req.body);
    const cur = await one<any>('SELECT status FROM content_items WHERE id=$1 AND workspace_id=$2', [id, ctx.workspaceId]);
    if (!cur) throw notFound();
    if (!TRANSITIONS[cur.status]?.includes(b.status)) throw bad(`"${cur.status}" durumundan "${b.status}" durumuna geçilemez.`);
    if (b.status === 'approved' && !can(ctx.role, 'content.approve')) throw forbidden('İçerik onayı için Sahip veya Yönetici rolü gerekir.');
    if (b.status === 'scheduled' && !b.scheduled_at) throw bad('Planlamak için tarih ve saat seçin.');
    if (b.status === 'published' && !b.manual) throw bad('Bu kanal için yayın bağlantısı yok. Paylaştıysanız "manuel yayımlandı" olarak işaretleyin.');
    await q(`UPDATE content_items SET status=$3, scheduled_at=coalesce($4,scheduled_at), updated_at=now() WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId, b.status, b.scheduled_at ?? null]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'content.status', targetId: id, meta: { from: cur.status, to: b.status, manual: !!b.manual } });
    if (b.status === 'approved') {
      const ci = await one<any>('SELECT scheduled_at, title FROM content_items WHERE id=$1', [id]);
      await emit(ctx.workspaceId, 'content.approved', `content:${id}:approved:${Date.now()}`, { content_id: id, title: ci.title, scheduled_at: ci.scheduled_at });
    }
    return { ok: true };
  });

  app.delete('/api/ws/content/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const r = await one('DELETE FROM content_items WHERE id=$1 AND workspace_id=$2 RETURNING id', [idParam(req), ctx.workspaceId]);
    if (!r) throw notFound();
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'content.delete', targetId: (r as any).id });
    return { ok: true };
  });

  // ---------- onaylar ----------
  app.get('/api/ws/approvals', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const pendingContent = await q(`SELECT id,title,format,updated_at FROM content_items WHERE workspace_id=$1 AND status='review' ORDER BY updated_at`, [ctx.workspaceId]);
    const items = await q(`SELECT a.*, u.name requested_by_name FROM approvals a LEFT JOIN users u ON u.id=a.requested_by WHERE a.workspace_id=$1 AND a.status='pending' ORDER BY a.created_at`, [ctx.workspaceId]);
    // En çok gündeme gelen soru üstte; yapay zekânın kendi elediği (kritik olmayan) öneriler yalnız sayı olarak döner
    items.sort((x: any, y: any) => Number(y.payload?.count ?? 1) - Number(x.payload?.count ?? 1));
    const auto = await one<any>(`SELECT count(*)::int n FROM approvals WHERE workspace_id=$1 AND status='auto'`, [ctx.workspaceId]);
    const learned = await one<any>(`SELECT count(*)::int n FROM approvals WHERE workspace_id=$1 AND kind='knowledge_suggestion' AND status='approved' AND coalesce(payload->>'answer','') <> ''`, [ctx.workspaceId]);
    return { content: pendingContent, items, auto_count: auto?.n ?? 0, learned_count: learned?.n ?? 0 };
  });

  // Birikmiş bilgi önerilerini tek seferde karara bağla
  app.post('/api/ws/approvals/decide-all', async (req) => {
    const ctx = await wsAuth(req, 'approvals.decide');
    const b = z.object({ decision: z.enum(['approved', 'rejected']) }).parse(req.body);
    const rows = await q<any>(`UPDATE approvals SET status=$2, decided_by=$3, decided_at=now() WHERE workspace_id=$1 AND status='pending' AND kind='knowledge_suggestion' RETURNING id, payload`, [ctx.workspaceId, b.decision, ctx.userId]);
    if (b.decision === 'approved' && rows.length) {
      const text = rows.map((r) => '- ' + String(r.payload?.text ?? '').trim()).filter((t) => t.length > 2).join('\n');
      const s = await one<{ id: string }>(`INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,created_by,mime_type) VALUES ($1,$2,'note',$3,$4,'text/plain') RETURNING id`, [
        ctx.workspaceId, `Toplu onaylanan bilgi önerileri (${new Date().toISOString().slice(0, 10)})`, text.slice(0, 200000), ctx.userId,
      ]);
      await enqueue('index_source', { sourceId: s!.id }, { workspaceId: ctx.workspaceId, key: `index:${s!.id}:1` });
    }
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'approval.decide_all', meta: { decision: b.decision, count: rows.length } });
    return { ok: true, count: rows.length };
  });

  app.post('/api/ws/approvals/:id/decide', async (req) => {
    const ctx = await wsAuth(req, 'approvals.decide');
    const id = idParam(req);
    const b = z.object({ decision: z.enum(['approved', 'rejected']), edited_text: z.string().trim().max(2000).optional(), answer: z.string().trim().min(2).max(2000).optional() }).parse(req.body);
    const a = await one<any>(`UPDATE approvals SET status=$3, decided_by=$4, decided_at=now() WHERE id=$1 AND workspace_id=$2 AND status='pending' RETURNING *`, [id, ctx.workspaceId, b.decision, ctx.userId]);
    if (!a) throw notFound('Onay kaydı bulunamadı veya zaten karara bağlandı.');
    if (a.kind === 'knowledge_suggestion' && b.decision === 'approved') {
      // Yeni düzen: sahibinin yazdığı CEVAP öğrenilir. Cevap yoksa (eski kullanım) öneri metni olduğu gibi kaydedilir.
      const topic = String(a.payload.text ?? '').replace(/\s+/g, ' ').trim();
      const note = b.answer ? answerNote(topic, b.answer) : b.edited_text || a.payload.text;
      await q(`UPDATE approvals SET payload = payload || $2::jsonb WHERE id=$1`, [id, JSON.stringify({ answer: b.answer ?? null })]);
      const s = await one<{ id: string }>(`INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,created_by,mime_type) VALUES ($1,$2,'note',$3,$4,'text/plain') RETURNING id`, [
        ctx.workspaceId, ('Sahibinden öğrenildi: ' + topic).slice(0, 80), note, ctx.userId,
      ]);
      await enqueue('index_source', { sourceId: s!.id }, { workspaceId: ctx.workspaceId, key: `index:${s!.id}:1` });
    }
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'approval.decide', targetId: id, meta: { decision: b.decision, kind: a.kind } });
    return { ok: true };
  });

  // ---------- genel bakış, arama, kullanım ----------
  app.get('/api/ws/overview', async (req) => {
    const ctx = await wsAuth(req, 'workspace.read');
    const ws = ctx.workspaceId;
    const [counts] = await q<any>(
      `SELECT
        (SELECT count(*)::int FROM content_items WHERE workspace_id=$1 AND status='review') review,
        (SELECT count(*)::int FROM approvals WHERE workspace_id=$1 AND status='pending') approvals,
        (SELECT count(*)::int FROM content_items WHERE workspace_id=$1 AND status='draft') drafts,
        (SELECT count(*)::int FROM tasks WHERE workspace_id=$1 AND status IN ('failed','blocked')) failed_tasks,
        (SELECT count(*)::int FROM tasks WHERE workspace_id=$1 AND status IN ('queued','running')) active_tasks,
        (SELECT count(*)::int FROM knowledge_sources WHERE workspace_id=$1 AND status='ready') sources,
        (SELECT count(*)::int FROM verified_facts WHERE workspace_id=$1) facts`,
      [ws],
    );
    const upcoming = await q(`SELECT id,title,scheduled_at,status FROM content_items WHERE workspace_id=$1 AND scheduled_at >= now() ORDER BY scheduled_at LIMIT 5`, [ws]);
    const recentTasks = await q(`SELECT id,goal,status,stage,agent_role,created_at FROM tasks WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 5`, [ws]);
    return { counts, upcoming, recentTasks, warnings: await knowledgeWarnings(ws), ai: aiStatus(), channels: [] };
  });

  app.get('/api/ws/search', async (req) => {
    const ctx = await wsAuth(req, 'workspace.read');
    const { q: term } = z.object({ q: z.string().trim().min(2).max(100) }).parse(req.query);
    const like = `%${term.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    const [content, sources, tasks] = await Promise.all([
      q(`SELECT id,title,status FROM content_items WHERE workspace_id=$1 AND (title ILIKE $2 OR body ILIKE $2) ORDER BY updated_at DESC LIMIT 8`, [ctx.workspaceId, like]),
      q(`SELECT id,title,kind FROM knowledge_sources WHERE workspace_id=$1 AND (title ILIKE $2 OR raw_text ILIKE $2) ORDER BY updated_at DESC LIMIT 8`, [ctx.workspaceId, like]),
      q(`SELECT id,goal title,status FROM tasks WHERE workspace_id=$1 AND goal ILIKE $2 ORDER BY created_at DESC LIMIT 8`, [ctx.workspaceId, like]),
    ]);
    return { content, sources, tasks };
  });

  app.get('/api/ws/usage', async (req) => {
    const ctx = await wsAuth(req, 'usage.read');
    const ws = await one<any>('SELECT monthly_token_limit,monthly_cost_limit_usd,max_concurrent_tasks,timezone FROM workspaces WHERE id=$1', [ctx.workspaceId]);
    const month = await one<any>(
      `SELECT coalesce(sum(input_tokens),0) input_tokens, coalesce(sum(output_tokens),0) output_tokens, coalesce(sum(cost_usd),0) cost_usd, count(*)::int calls,
              coalesce(sum(CASE WHEN is_mock THEN 1 ELSE 0 END),0)::int mock_calls
         FROM usage_events WHERE workspace_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2`,
      [ctx.workspaceId, ws.timezone],
    );
    const recent = await q(`SELECT created_at,provider,model,input_tokens,output_tokens,cost_usd,is_mock,task_id FROM usage_events WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 50`, [ctx.workspaceId]);
    return { limits: ws, month, recent, pricing: { inputPerM: config.ai.inputPricePerM, outputPerM: config.ai.outputPricePerM, note: 'Fiyatlar .env üzerinden ayarlanır; sağlayıcının güncel fiyat sayfasıyla doğrulayın.' } };
  });

  app.get('/api/ws/audit', async (req) => {
    const ctx = await wsAuth(req, 'audit.read');
    return q(`SELECT a.created_at,a.action,a.target_type,a.target_id,a.meta,u.name user_name FROM audit_events a LEFT JOIN users u ON u.id=a.user_id WHERE a.workspace_id=$1 ORDER BY a.created_at DESC LIMIT 200`, [ctx.workspaceId]);
  });

  app.get('/api/ws/export', async (req, reply) => {
    const ctx = await wsAuth(req, 'workspace.update');
    const ws = ctx.workspaceId;
    const data = {
      exported_at: new Date().toISOString(),
      workspace: await one('SELECT * FROM workspaces WHERE id=$1', [ws]),
      knowledge_sources: await q('SELECT id,title,kind,version,valid_from,valid_until,raw_text,created_at FROM knowledge_sources WHERE workspace_id=$1', [ws]),
      verified_facts: await q('SELECT * FROM verified_facts WHERE workspace_id=$1', [ws]),
      content_items: await q('SELECT * FROM content_items WHERE workspace_id=$1', [ws]),
      tasks: await q('SELECT id,agent_role,goal,status,output,created_at FROM tasks WHERE workspace_id=$1', [ws]),
    };
    await audit({ workspaceId: ws, userId: ctx.userId, action: 'workspace.export' });
    reply.header('content-disposition', `attachment; filename="rgn-ai-export-${ws}.json"`);
    return data;
  });

  // ---------- yönetim paneli (platform yöneticisi) ----------
  async function adminAuth(req: FastifyRequest) {
    const ctx = await auth(req);
    if (!ctx.isAdmin) throw forbidden();
    return ctx;
  }

  app.get('/api/admin/overview', async (req) => {
    const ctx = await adminAuth(req);
    await audit({ userId: ctx.userId, action: 'admin.view_overview', ip: req.ip });
    // Yönetici toplu metrik görür; çalışma alanlarının içerik/belge metnine bu uçtan erişemez.
    const [totals] = await q<any>(`SELECT (SELECT count(*)::int FROM users) users, (SELECT count(*)::int FROM organizations) orgs, (SELECT count(*)::int FROM workspaces) workspaces,
       (SELECT count(*)::int FROM jobs WHERE status='failed') failed_jobs, (SELECT count(*)::int FROM jobs WHERE status='pending') pending_jobs`);
    const workspaces = await q(
      `SELECT w.id,w.name,o.name org,w.monthly_token_limit,w.monthly_cost_limit_usd,w.is_test_data,
              (SELECT count(*)::int FROM memberships m WHERE m.workspace_id=w.id) members,
              (SELECT coalesce(sum(input_tokens+output_tokens),0) FROM usage_events e WHERE e.workspace_id=w.id AND e.created_at >= date_trunc('month', now())) month_tokens,
              (SELECT coalesce(sum(cost_usd),0) FROM usage_events e WHERE e.workspace_id=w.id AND e.created_at >= date_trunc('month', now())) month_cost
         FROM workspaces w JOIN organizations o ON o.id=w.organization_id ORDER BY w.created_at DESC`,
    );
    const failedJobs = await q(`SELECT id,type,last_error,attempts,updated_at FROM jobs WHERE status='failed' ORDER BY updated_at DESC LIMIT 20`);
    const outbox = await q(`SELECT id,to_email,subject,status,created_at FROM email_outbox ORDER BY created_at DESC LIMIT 20`);
    return { totals, workspaces, failedJobs, outbox, ai: aiStatus(), productName: await getProductName() };
  });

  app.patch('/api/admin/workspaces/:id/limits', async (req) => {
    const ctx = await adminAuth(req);
    const id = idParam(req);
    const b = z.object({ monthly_token_limit: z.number().int().min(0).optional(), monthly_cost_limit_usd: z.number().min(0).optional(), max_concurrent_tasks: z.number().int().min(1).max(50).optional() }).parse(req.body);
    await q(`UPDATE workspaces SET monthly_token_limit=coalesce($2,monthly_token_limit), monthly_cost_limit_usd=coalesce($3,monthly_cost_limit_usd), max_concurrent_tasks=coalesce($4,max_concurrent_tasks) WHERE id=$1`, [
      id, b.monthly_token_limit ?? null, b.monthly_cost_limit_usd ?? null, b.max_concurrent_tasks ?? null,
    ]);
    await audit({ workspaceId: id, userId: ctx.userId, action: 'admin.update_limits', meta: b });
    return { ok: true };
  });

  app.put('/api/admin/settings', async (req) => {
    const ctx = await adminAuth(req);
    const b = z.object({ productName: z.string().trim().min(2).max(60) }).parse(req.body);
    await setProductName(b.productName);
    await audit({ userId: ctx.userId, action: 'admin.set_product_name', meta: b });
    return { ok: true };
  });

  await registerModules(app);
  await registerSalesBot(app);
  await registerSiteLeads(app);
  await registerSiteChatInbox(app);
  await registerPlisaSync(app);

  // ---------- arayüz ----------
  const webDir = path.resolve('dist/web');
  const siteDir = path.resolve('site');
  if (opts.serveWeb) {
    if (fs.existsSync(webDir)) await app.register(fastifyStatic, { root: webDir, prefix: '/app/', decorateReply: false });
    if (config.siteEnabled && fs.existsSync(siteDir)) await app.register(fastifyStatic, { root: siteDir, prefix: '/', extensions: ['html'], index: ['index.html'] });
    else app.get('/', async (_req, reply) => reply.redirect('/app/'));
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Uç nokta bulunamadı.', code: 'NOT_FOUND' });
      if (req.url.startsWith('/app') || !config.siteEnabled) return reply.type('text/html').send(fs.readFileSync(path.join(webDir, 'index.html')));
      return reply.status(404).type('text/html').send(fs.existsSync(path.join(siteDir, '404.html')) ? fs.readFileSync(path.join(siteDir, '404.html')) : 'Sayfa bulunamadı');
    });
  }

  return app;
}
