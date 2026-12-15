// RGN AI talepleri -> pliseperdegaziantep.com "Müşteri Talepleri" (site CRM ana kayıttır).
// Hangi kanaldan gelirse gelsin (site sohbeti, WhatsApp, Instagram/Messenger, web formu, elle girilen) telefonlu yeni talep
// kalıcı kuyruğa alınır ve HMAC imzalı olarak sitenin /api/crm/intake/rgn ucuna gönderilir. Atamayı ve aşamaları site yapar;
// RGN yalnız dönen talep no + aşama + sorumluyu gösterir (durum eşitleme 10 dk'da bir).
// Müşteriye HİÇBİR mesaj gönderilmez. KVKK: siteye yalnız ad, telefon, il, ilçe, kısa istek, hizmet türü, kanal, aydınlatma kaydı gider;
// e-posta, sohbet dökümü, sosyal medya kullanıcı adı gitmez. Sır/anahtar log'a yazılmaz.
// Ortam: SITE_LEAD_SECRET (≥32, sitedeki RGN_LEAD_SECRET ile aynı), SITE_LEAD_WORKSPACE (çalışma alanı kimliği),
//        SITE_LEAD_URL (varsayılan https://pliseperdegaziantep.com/api/crm/intake/rgn), SITE_LEAD_NOTICE_VERSION (isteğe bağlı).
// modules.ts / automations.ts / whatsapp.ts'e dokunmaz: yeni görüşmeleri kendi taramasıyla bulur.
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { q, one } from './db.js';
import { wsAuth, idParam, notFound, bad } from './http.js';
import { enqueue, registerJob, NonRetryableError } from './jobs.js';

export const DEFAULT_SITE_LEAD_URL = 'https://pliseperdegaziantep.com/api/crm/intake/rgn';
export const DEFAULT_NOTICE_VERSION = 'rgn-kanal-aydinlatma-taslak-2026-12-15';

/** Sitedeki lead-stages.ts / lead-view.ts TEAM_STAGES ile aynı sıra ve ekip dili. */
export const SITE_STAGES: [string, string][] = [
  ['yeni', 'Yeni talep'], ['iletisim', 'Arandı'], ['kesif', 'Keşif/ölçü planlandı'], ['teklif', 'Teklif verildi'], ['siparis', 'Siparişe döndü'], ['kayip', 'Olmadı'],
];

/** RGN görüşme kanalı -> sitenin kanal adı (crm_v5 leads_channel_chk). Listede olmayan kanal siteye gönderilmez. */
export const CHANNEL_MAP: Record<string, string> = {
  site_chat: 'site_sohbet', web_form: 'web_form', whatsapp: 'whatsapp', whatsapp_manual: 'whatsapp', instagram_dm: 'instagram',
  instagram_manual: 'instagram', messenger: 'facebook', phone: 'telefon', manual: 'diger', webhook: 'diger', email: 'eposta',
};

export type SiteLeadConfig = { url: string; statusUrl: string; secret: string; workspaceId: string; noticeVersion: string };
export function siteLeadConfig(env: Record<string, string | undefined> = process.env): SiteLeadConfig | null {
  const secret = (env.SITE_LEAD_SECRET ?? '').trim();
  const workspaceId = (env.SITE_LEAD_WORKSPACE ?? '').trim();
  const url = (env.SITE_LEAD_URL ?? '').trim() || DEFAULT_SITE_LEAD_URL;
  if (secret.length < 32 || !/^[0-9a-f-]{36}$/i.test(workspaceId) || !/^https:\/\//.test(url)) return null;
  return { url, statusUrl: url.replace(/\/+$/, '') + '/status', secret, workspaceId, noticeVersion: (env.SITE_LEAD_NOTICE_VERSION ?? '').trim().slice(0, 60) || DEFAULT_NOTICE_VERSION };
}

export function signBody(secret: string, body: string, nowSec = Math.floor(Date.now() / 1000)) {
  const ts = String(nowSec);
  return { 'x-rgn-timestamp': ts, 'x-rgn-signature': `sha256=${crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}` };
}

/** Görüşmenin ilk mesajından kısa istek: sohbet dökümü, "Ad:/Telefon:" satırları, telefon, e-posta, bağlantı atılır. */
export function shortIstek(raw: string | null | undefined): string {
  let t = String(raw ?? '');
  t = t.split(/---\s*Sohbet\s*---/i)[0];
  const note = /^Not:\s*(.+)$/im.exec(t)?.[1];
  if (note) t = note;
  t = t.split('\n').filter((l) => !/^\s*(Ad|Telefon|Konum|E-?posta)\s*:/i.test(l) && !/^\s*\[Site satış botu\]/i.test(l)).join(' ');
  return t
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-posta]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[bağlantı]')
    .replace(/(\+?\d[\d\s().-]{8,}\d)/g, '[telefon]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** "Konum: Şahinbey / Gaziantep" -> {district, city}. */
export function placeFrom(raw: string | null | undefined, city?: string | null) {
  const m = /^Konum:\s*(.+)$/im.exec(String(raw ?? ''))?.[1]?.trim();
  if (m && !/belirtilmedi/i.test(m)) {
    const parts = m.split('/').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return { district: parts[0].slice(0, 40), city: parts[1].slice(0, 40) };
    return { district: '', city: (city || parts[0] || '').slice(0, 40) };
  }
  return { district: '', city: (city ?? '').slice(0, 40) };
}

const nameFor = (n: string | null | undefined) => {
  const s = String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s.length >= 2 && /\p{L}/u.test(s) && !/^site ziyaretçisi$/i.test(s) ? s : 'Müşteri';
};

// ---------------------------------------------------------------- tarama: yeni talepleri kuyruğa al
export async function sweepSiteLeads(cfg = siteLeadConfig()) {
  if (!cfg) return 0;
  const since = await one<{ applied_at: string }>(`SELECT applied_at FROM schema_migrations WHERE name='038_site_leads.sql'`);
  const channels = Object.keys(CHANNEL_MAP);
  const rows = await q<any>(
    `SELECT c.id, c.channel, c.contact_id, c.created_at, ct.city,
            (SELECT m.body FROM messages m WHERE m.conversation_id=c.id AND m.direction='in' ORDER BY m.created_at LIMIT 1) first_msg,
            (SELECT s.consent_at FROM chat_sessions s WHERE s.conversation_id=c.id ORDER BY s.consent_at DESC NULLS LAST LIMIT 1) consent_at,
            c.tags
       FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
      WHERE c.workspace_id=$1 AND c.channel = ANY($2) AND ct.phone IS NOT NULL AND ct.phone <> ''
        AND c.created_at >= greatest(coalesce($3::timestamptz, now()), now() - interval '7 days')
        AND NOT EXISTS (SELECT 1 FROM site_leads s WHERE s.conversation_id=c.id)
        -- Plisa V2 (site içi sohbet) talepleri sitede zaten açıldı: geri gönderilmez (plisasync.ts).
        AND NOT EXISTS (SELECT 1 FROM messages pm WHERE pm.conversation_id=c.id AND pm.provider_message_id LIKE 'plisa_v2:%')
      ORDER BY c.created_at LIMIT 50`,
    [cfg.workspaceId, channels, since?.applied_at ?? null],
  );
  let n = 0;
  for (const r of rows) {
    const place = placeFrom(r.first_msg, r.city);
    const cat = (r.tags ?? []).find((t: string) => t === 'olcu_montaj' || t === 'demonte');
    const ins = await one<{ id: string }>(
      `INSERT INTO site_leads(workspace_id,conversation_id,contact_id,channel,istek,city,district,service,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()) ON CONFLICT DO NOTHING RETURNING id`,
      [cfg.workspaceId, r.id, r.contact_id, CHANNEL_MAP[r.channel] ?? 'diger', shortIstek(r.first_msg) || null, place.city || null, place.district || null,
        cat === 'olcu_montaj' ? 'montajli' : cat === 'demonte' ? 'demonte' : null],
    );
    if (ins) { await enqueue('site_lead_send', { id: ins.id }, { workspaceId: cfg.workspaceId, key: `sitelead:${ins.id}:0`, maxAttempts: 8 }); n++; }
  }
  // Geçici hatayla kalanlar: 15 dk'da bir yeniden dene (en fazla 40 deneme).
  const stale = await q<any>(`SELECT id, attempts FROM site_leads WHERE workspace_id=$1 AND status='hata' AND attempts < 40 AND updated_at < now() - interval '15 minutes' LIMIT 20`, [cfg.workspaceId]);
  for (const s of stale) await enqueue('site_lead_send', { id: s.id }, { workspaceId: cfg.workspaceId, key: `sitelead:${s.id}:${s.attempts}`, maxAttempts: 1 });
  return n;
}

// ---------------------------------------------------------------- gönderim
export async function buildPayload(id: string, cfg: SiteLeadConfig) {
  const r = await one<any>(
    `SELECT s.*, ct.name, ct.phone, c.created_at conv_created,
            (SELECT x.consent_at FROM chat_sessions x WHERE x.conversation_id=s.conversation_id ORDER BY x.consent_at DESC NULLS LAST LIMIT 1) consent_at
       FROM site_leads s LEFT JOIN contacts ct ON ct.id=s.contact_id LEFT JOIN conversations c ON c.id=s.conversation_id WHERE s.id=$1`,
    [id],
  );
  if (!r) return null;
  const need: Record<string, string> = {};
  if (r.istek) need.message = r.istek;
  if (r.service) need.service = r.service;
  const shown = new Date(r.consent_at ?? r.conv_created ?? r.created_at);
  return {
    row: r,
    body: {
      external_id: r.id, channel: r.channel, name: nameFor(r.name), phone: r.phone ?? '', city: r.city ?? '', district: r.district ?? '', need,
      // Aydınlatma kaydı: site sohbetinde formdaki onay zamanı; diğer kanallarda talebin oluştuğu an (hukukçu onayı bekleyen taslak sürüm).
      notice: { version: cfg.noticeVersion, shown_at: (isNaN(shown.getTime()) ? new Date() : shown).toISOString() },
    },
  };
}

export async function sendSiteLead(id: string, cfg = siteLeadConfig(), doFetch: typeof fetch = fetch) {
  if (!cfg) throw new NonRetryableError('Site köprüsü ayarlı değil (SITE_LEAD_SECRET / SITE_LEAD_WORKSPACE).');
  const p = await buildPayload(id, cfg);
  if (!p) return;
  if (p.row.status === 'iletildi' || p.row.status === 'gecersiz') return;
  const body = JSON.stringify(p.body);
  const fail = async (msg: string, status: 'hata' | 'gecersiz') =>
    q(`UPDATE site_leads SET status=$2, last_error=$3, attempts=attempts+1, updated_at=now() WHERE id=$1`, [id, status, msg.slice(0, 300)]);
  let res: Response;
  try {
    res = await doFetch(cfg.url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'RGN-AI/1.0 (talep köprüsü)', ...signBody(cfg.secret, body) }, body, signal: AbortSignal.timeout(15000) });
  } catch {
    await fail('Siteye ulaşılamadı; yeniden denenecek.', 'hata');
    throw new Error('site_lead ağ hatası');
  }
  const j: any = await res.json().catch(() => ({}));
  if (res.ok && j?.ok && typeof j.ref === 'string') {
    await q(
      `UPDATE site_leads SET status='iletildi', site_ref=$2, site_stage=CASE WHEN $3 = ANY($6::text[]) THEN $3 ELSE site_stage END, site_assignee=$4, site_duplicate=$5,
              last_error=NULL, attempts=attempts+1, sent_at=now(), synced_at=now(), updated_at=now() WHERE id=$1`,
      [id, j.ref.slice(0, 40), String(j.stage ?? 'yeni'), j.assignee ? String(j.assignee).slice(0, 60) : null, j.duplicate === true, SITE_STAGES.map((s) => s[0])],
    );
    return;
  }
  const err = typeof j?.error === 'string' ? j.error : `HTTP ${res.status}`;
  if (res.status === 422 || res.status === 400 || res.status === 413) { await fail(`Site kabul etmedi: ${err}`, 'gecersiz'); throw new NonRetryableError('site_lead geçersiz'); }
  if (res.status === 401) { await fail('İmza reddedildi: iki taraftaki anahtar aynı mı?', 'hata'); throw new NonRetryableError('site_lead imza'); }
  await fail(res.status === 503 && j?.code === 'kapali' ? 'Sitede köprü kapalı (RGN_LEAD_SECRET / crm_v5 anahtarı).' : `Site geçici hata: ${err}`, 'hata');
  throw new Error('site_lead geçici hata');
}

// ---------------------------------------------------------------- durum eşitleme (site ana kayıt)
export async function syncSiteLeadStatus(cfg = siteLeadConfig(), doFetch: typeof fetch = fetch) {
  if (!cfg) return 0;
  const rows = await q<any>(
    `SELECT id FROM site_leads WHERE workspace_id=$1 AND status='iletildi' AND (site_stage NOT IN ('siparis','kayip') OR synced_at < now() - interval '1 day')
        AND sent_at > now() - interval '90 days' ORDER BY synced_at NULLS FIRST LIMIT 100`,
    [cfg.workspaceId],
  );
  if (!rows.length) return 0;
  const body = JSON.stringify({ external_ids: rows.map((r) => r.id) });
  const res = await doFetch(cfg.statusUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'RGN-AI/1.0 (talep köprüsü)', ...signBody(cfg.secret, body) }, body, signal: AbortSignal.timeout(15000) });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j?.ok || !Array.isArray(j.items)) throw new Error(`durum alınamadı (${res.status})`);
  const stages = SITE_STAGES.map((s) => s[0]);
  let n = 0;
  for (const it of j.items) {
    if (typeof it?.external_id !== 'string' || !stages.includes(it.stage)) continue;
    await q(
      `UPDATE site_leads SET site_stage=$3, site_assignee=$4, site_lost_reason=$5, site_ref=coalesce($6, site_ref), synced_at=now(), updated_at=now() WHERE id=$1 AND workspace_id=$2`,
      [it.external_id, cfg.workspaceId, it.stage, it.assignee ? String(it.assignee).slice(0, 60) : null, it.lost_reason ? String(it.lost_reason).slice(0, 40) : null, typeof it.ref === 'string' ? it.ref.slice(0, 40) : null],
    );
    n++;
  }
  await q(`UPDATE site_leads SET synced_at=now() WHERE id = ANY($1::uuid[]) AND synced_at IS NULL`, [rows.map((r) => r.id)]);
  return n;
}

registerJob('site_lead_sweep', async () => { await sweepSiteLeads(); });
registerJob('site_lead_send', async (p: { id: string }) => { await sendSiteLead(p.id); });
registerJob('site_lead_status', async () => { await syncSiteLeadStatus(); });

let timer: NodeJS.Timeout | null = null;
/** index.ts çağırır (testte çağrılmaz): dakikada bir tarama, 10 dk'da bir durum eşitleme. Ayar yoksa hiçbir şey yapmaz. */
export function startSiteLeadTicker(ms = 60_000) {
  const tick = async () => {
    if (siteLeadConfig()) {
      const slot = Math.floor(Date.now() / ms);
      await enqueue('site_lead_sweep', {}, { key: `slsweep:${slot}`, maxAttempts: 1 }).catch(() => {});
      await enqueue('site_lead_status', {}, { key: `slstatus:${Math.floor(Date.now() / 600_000)}`, maxAttempts: 1 }).catch(() => {});
    }
    timer = setTimeout(tick, ms);
  };
  timer = setTimeout(tick, 5_000);
}
export function stopSiteLeadTicker() { if (timer) clearTimeout(timer); }

// ---------------------------------------------------------------- API (panel)
export async function registerSiteLeads(app: FastifyInstance) {
  app.get('/api/ws/site-leads', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const cfg = siteLeadConfig();
    const items = await q<any>(
      `SELECT s.id, s.conversation_id, s.channel, s.istek, s.city, s.district, s.service, s.status, s.site_ref, s.site_stage, s.site_assignee,
              s.site_lost_reason, s.site_duplicate, s.attempts, s.last_error, s.sent_at, s.synced_at, s.created_at, ct.name, ct.phone
         FROM site_leads s LEFT JOIN contacts ct ON ct.id=s.contact_id WHERE s.workspace_id=$1 ORDER BY s.created_at DESC LIMIT 300`,
      [ctx.workspaceId],
    );
    return {
      items, stages: SITE_STAGES,
      bridge: { enabled: !!cfg && cfg.workspaceId === ctx.workspaceId, target: cfg ? new URL(cfg.url).host : null },
    };
  });
  app.post('/api/ws/site-leads/:id/retry', async (req) => {
    const ctx = await wsAuth(req, 'inbox.reply');
    const id = idParam(req);
    const r = await one<any>(`SELECT id, status, attempts FROM site_leads WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId]);
    if (!r) throw notFound();
    if (r.status === 'iletildi') return { ok: true, already: true };
    if (!siteLeadConfig()) throw bad('Site köprüsü ayarlı değil. Yöneticiniz SITE_LEAD_SECRET ve SITE_LEAD_WORKSPACE ayarlarını girmeli.');
    await q(`UPDATE site_leads SET status='bekliyor', last_error=NULL, updated_at=now() WHERE id=$1`, [id]);
    await enqueue('site_lead_send', { id }, { workspaceId: ctx.workspaceId, key: `sitelead:${id}:manual:${Date.now()}`, maxAttempts: 3 });
    return { ok: true };
  });
  app.post('/api/ws/site-leads/sync', async (req) => {
    const ctx = await wsAuth(req, 'inbox.read');
    const cfg = siteLeadConfig();
    if (!cfg || cfg.workspaceId !== ctx.workspaceId) throw bad('Site köprüsü bu çalışma alanı için açık değil.');
    await enqueue('site_lead_sweep', {}, { key: `slsweep:manual:${Date.now()}`, maxAttempts: 1 });
    await enqueue('site_lead_status', {}, { key: `slstatus:manual:${Date.now()}`, maxAttempts: 1 });
    return { ok: true };
  });
}
