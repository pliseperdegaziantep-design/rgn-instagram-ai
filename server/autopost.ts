// Otomatik paylaşım: ekip görsel ve videolarını medya kütüphanesine bırakır; sistem haftalık hedefe göre
// Reels, gönderi ve hikâye planlar, yapay zekâ ile açıklama + hashtag yazar ve planlanan saatte Instagram'da yayımlar.
// Ayarlardan kapatılabilir; her planlı paylaşım yayından önce düzenlenebilir veya iptal edilebilir.
import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { q, one } from './db.js';
import { config } from './config.js';
import { wsAuth, bad, notFound, idParam, HttpError } from './http.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';
import { queuePublish, signedMediaUrl, setAfterPublishHook, kindLabel } from './meta/instagram.js';
import { zonedToUtc } from './time.js';
import { chat, costUsd } from './ai/provider.js';
import { searchKnowledge } from './knowledge.js';

type Kind = 'reels' | 'image' | 'story';
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB ?? 300);
const TZ = 'Europe/Istanbul';
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

async function settings(ws: string) {
  return (
    (await one<any>(`SELECT * FROM autopost_settings WHERE workspace_id=$1`, [ws])) ??
    (await one<any>(`INSERT INTO autopost_settings(workspace_id) VALUES ($1) ON CONFLICT (workspace_id) DO UPDATE SET workspace_id=EXCLUDED.workspace_id RETURNING *`, [ws]))
  );
}

async function igConnected(ws: string) {
  return !!(await one(`SELECT 1 FROM ig_accounts a JOIN connections c ON c.id=a.connection_id WHERE a.workspace_id=$1 AND c.status='connected' LIMIT 1`, [ws]));
}

// ---------------- Açıklama yazarı ----------------
const CAPTION_SYSTEM = `Sen bir Türk perakende markasının Instagram metin yazarısın. Görevin verilen paylaşım için açıklama (caption) yazmak.
Kurallar:
- Marka adı, ürün, fiyat, kargo, garanti, teslim süresi gibi gerçekler YALNIZCA verilen marka bilgisinden ve nottan gelir. Girdide olmayan rakam, indirim, süre UYDURMA. Başka bir markanın adını asla kullanma.
- İlk satır kanca: merak uyandıran ya da müşterinin sorununu söyleyen tek cümle (en fazla 90 karakter). Tıklama tuzağı ve büyük harfle bağırma yok.
- Ardından 2-4 kısa satır: görselde/videoda anlatılan şey ve müşteriye faydası; "siz" dili, sıcak ve sade.
- Son satır eylem çağrısı: ölçü ve fiyat için DM veya WhatsApp (marka bilgisinde site varsa site).
- Toplam 300-900 karakter. Emoji en fazla 3.
- Sonra boş satır ve 8-12 hashtag (ürün + şehir/Türkiye + genel; Türkçe karakterli ve karaktersiz karışık).
- "Görsel", "not", "girdi", "yapay zekâ" gibi iç ifadeler kullanma. Yalnızca açıklama metnini yaz, başka hiçbir şey yazma.`;

async function aiBudgetOk(ws: string) {
  const w = await one<any>(`SELECT timezone, monthly_token_limit, monthly_cost_limit_usd FROM workspaces WHERE id=$1`, [ws]);
  const used = await one<any>(
    `SELECT coalesce(sum(input_tokens+output_tokens),0) tok, coalesce(sum(cost_usd),0) cost FROM usage_events
      WHERE workspace_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2`,
    [ws, w?.timezone ?? TZ],
  );
  return Number(used.tok) + 4000 <= Number(w?.monthly_token_limit ?? 0) && Number(used.cost) < Number(w?.monthly_cost_limit_usd ?? 0);
}

export async function writeCaption(ws: string, kind: Kind, media: { name?: string | null; note?: string | null }, extraNote?: string | null) {
  const w = await one<any>(`SELECT name, industry FROM workspaces WHERE id=$1`, [ws]);
  const topic = [media.note, media.name?.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ')].filter(Boolean).join(' — ');
  const facts = await q<any>(`SELECT label, value, unit FROM verified_facts WHERE workspace_id=$1 AND (valid_until IS NULL OR valid_until >= current_date) ORDER BY category, label LIMIT 40`, [ws]).catch(() => []);
  const chunks = await searchKnowledge(ws, `${w?.name ?? ''} ${topic}`.slice(0, 300), 4).catch(() => []);
  const recent = await q<any>(`SELECT left(body, 90) b FROM content_items WHERE workspace_id=$1 AND format='autopost' AND body<>'' ORDER BY created_at DESC LIMIT 6`, [ws]);
  const fallback = () => {
    const base = media.note?.trim() || `${w?.name ?? 'Markamız'}`;
    return `${base}\n\nÖlçü ve fiyat için bize DM'den ya da WhatsApp'tan yazabilirsiniz.`;
  };
  if (!(await aiBudgetOk(ws))) return fallback();
  const user = [
    `Marka: ${w?.name}${w?.industry ? ` (${w.industry})` : ''}`,
    `Paylaşım türü: ${kind === 'reels' ? 'Reels videosu' : 'fotoğraf gönderisi'}`,
    `Paylaşımda ne var (ekibin notu / dosya adı): ${topic || '(not yok — markanın genel ürününü anlat, görsel hakkında ayrıntı uydurma)'}`,
    extraNote ? `Markanın genel yazım notu: ${extraNote}` : '',
    facts.length ? `Doğrulanmış marka bilgisi:\n${facts.map((f) => `- ${f.label}: ${f.value}${f.unit ? ' ' + f.unit : ''}`).join('\n')}` : '',
    chunks.length ? `Marka bilgi kaynağı:\n${chunks.map((k: any) => `- ${String(k.content).slice(0, 400)}`).join('\n')}` : '',
    recent.length ? `Son paylaşımların ilk satırları (aynı kancayı tekrarlama):\n${recent.map((r) => `- ${r.b.split('\n')[0]}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  try {
    const r = await chat(CAPTION_SYSTEM, user, { maxTokens: 900 });
    await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
      ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
    ]);
    const t = r.text.replace(/\r/g, '').replace(/^["“]|["”]$/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (r.isMock || t.length < 60) return fallback();
    return t.slice(0, 2200);
  } catch (e: any) {
    console.error('[autopost] açıklama yazılamadı', e?.message ?? e);
    return fallback();
  }
}

// ---------------- Planlayıcı ----------------
function localParts(d: Date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return f; // YYYY-MM-DD
}

async function pickMedia(ws: string, kind: 'image' | 'video', forStory: boolean, reuse: boolean) {
  const col = forStory ? 'story_used_count' : 'used_count';
  return one<any>(
    `SELECT * FROM media_library WHERE workspace_id=$1 AND kind=$2 ${reuse ? '' : `AND ${col}=0`}
      ORDER BY ${col} ASC, last_used_at ASC NULLS FIRST, created_at ASC LIMIT 1`,
    [ws, kind],
  );
}

async function createScheduled(ws: string, userId: string | null, kind: Kind, media: any, at: string, note: string | null) {
  const keys = kind === 'story' ? [media.story_key || media.key] : [media.key];
  const caption = kind === 'story' ? '' : await writeCaption(ws, kind, media, note);
  // Reels başlığı YouTube'da da görünür: açıklamanın ilk satırı (kanca)
  const hook = caption.split('\n')[0].replace(/#[\p{L}\p{N}_]+/gu, '').trim();
  const title = (kind === 'reels' && hook.length >= 10 ? hook : `${kindLabel(kind)} · ${media.note || media.name || 'Medya'}`).slice(0, 100);
  const c = await one<any>(
    `INSERT INTO content_items(workspace_id,title,format,channel,status,body,scheduled_at,created_by,auto_publish,media_kind,media_keys,media_id,cross_post,video_key)
     VALUES ($1,$2,'autopost','instagram','approved',$3,$4,$5,true,$6,$7,$8,$9,$10) RETURNING id`,
    // Reels bağlı tüm platformlara, fotoğraf gönderisi Threads/Pinterest/X'e de gider; hikâye yalnızca Instagram
    [ws, title, caption, at, userId, kind, keys, media.id, kind !== 'story', kind === 'reels' ? keys[0] : null],
  );
  await q(
    `UPDATE media_library SET ${kind === 'story' ? 'story_used_count=story_used_count+1' : 'used_count=used_count+1'}, last_used_at=now() WHERE id=$1`,
    [media.id],
  );
  try {
    await queuePublish(ws, userId, c.id);
  } catch (e: any) {
    await q(`UPDATE content_items SET status='failed', updated_at=now() WHERE id=$1`, [c.id]);
    throw e;
  }
  return c.id;
}

/** Önümüzdeki 30 saat içindeki boş saatleri doldurur. Aynı saate ikinci paylaşım koymaz. */
export async function planWorkspace(ws: string, userId: string | null = null) {
  const s = await settings(ws);
  if (!(await igConnected(ws))) return { created: 0, reason: 'Instagram bağlı değil' };
  const now = Date.now();
  const horizon = now + 30 * 3600 * 1000;
  const minAt = now + 10 * 60 * 1000;
  const taken = new Set(
    (await q<any>(`SELECT scheduled_at FROM content_items WHERE workspace_id=$1 AND format='autopost' AND scheduled_at > now() - interval '1 hour' AND status <> 'failed'`, [ws])).map(
      (r) => new Date(r.scheduled_at).toISOString(),
    ),
  );
  const count = async (kind: string) =>
    Number(
      (await one<any>(
        `SELECT count(*)::int n FROM content_items WHERE workspace_id=$1 AND format='autopost' AND media_kind=$2 AND status NOT IN ('failed','draft') AND scheduled_at > now() - interval '7 days'`,
        [ws, kind],
      )).n,
    );
  const days = [localParts(new Date(now)), localParts(new Date(now + 24 * 3600 * 1000)), localParts(new Date(now + 48 * 3600 * 1000))];
  const slot = (day: string, hm: string) => zonedToUtc(`${day}T${hm}`, TZ);
  let created = 0;
  const errors: string[] = [];

  // Gönderi + Reels saatleri
  for (const day of days)
    for (const hm of (s.post_times as string[]).filter((t) => HHMM.test(t))) {
      const at = slot(day, hm);
      const t = new Date(at).getTime();
      if (t < minAt || t > horizon || taken.has(at)) continue;
      const reels = await count('reels');
      const posts = await count('image');
      const wantR = reels < s.reels_per_week, wantP = posts < s.posts_per_week;
      if (!wantR && !wantP) continue;
      // Hedefe oranla en geride kalan tür önce; o türde medya yoksa diğeri
      const order: Kind[] = !wantR ? ['image'] : !wantP ? ['reels'] : reels / Math.max(1, s.reels_per_week) <= posts / Math.max(1, s.posts_per_week) ? ['reels', 'image'] : ['image', 'reels'];
      for (const kind of order) {
        const m = await pickMedia(ws, kind === 'reels' ? 'video' : 'image', false, s.reuse_media);
        if (!m) continue;
        try {
          await createScheduled(ws, userId, kind, m, at, s.caption_note);
          taken.add(at);
          created++;
        } catch (e: any) {
          errors.push(String(e?.message ?? e));
        }
        break;
      }
    }

  // Hikâye saatleri
  if (s.stories_per_day > 0)
    for (const day of days)
      for (const hm of (s.story_times as string[]).filter((t) => HHMM.test(t)).slice(0, s.stories_per_day)) {
        const at = slot(day, hm);
        const t = new Date(at).getTime();
        if (t < minAt || t > horizon || taken.has(at)) continue;
        const m = (await pickMedia(ws, 'image', true, s.reuse_media)) ?? (await pickMedia(ws, 'video', true, s.reuse_media));
        if (!m) break;
        try {
          await createScheduled(ws, userId, 'story', m, at, null);
          taken.add(at);
          created++;
        } catch (e: any) {
          errors.push(String(e?.message ?? e));
        }
      }
  return { created, errors: errors.slice(0, 3) };
}

registerJob('autopost_tick', async () => {
  return; // Otomatik Instagram gönderisi kapalı (26.11.2026): Instagram'ı Ferhat kendisi paylaşıyor
  for (const r of await q<any>(`SELECT workspace_id FROM autopost_settings WHERE enabled`)) {
    try {
      await planWorkspace(r.workspace_id);
    } catch (e: any) {
      console.error('[autopost] plan hatası', r.workspace_id, e?.message ?? e);
    }
  }
});
let timer: NodeJS.Timeout | null = null;
function startTicker() {
  if (timer) return;
  const tick = async () => {
    const hour = Math.floor(Date.now() / 3600000);
    void hour; // otomatik Instagram gönderisi kapalı; kuyruk kaydı üretilmez
    timer = setTimeout(tick, 15 * 60 * 1000);
  };
  setTimeout(tick, 20 * 1000);
}

// Gönderi yayımlanınca aynı görseli 30 dk sonra hikâyede de paylaş (ayar açıksa)
setAfterPublishHook(async (j, mediaId) => {
  if (!mediaId || j.media_kind !== 'image') return;
  const ci = await one<any>(`SELECT media_id, format FROM content_items WHERE id=$1`, [j.content_item_id]);
  if (!ci?.media_id || ci.format !== 'autopost') return;
  const s = await settings(j.workspace_id);
  if (!s.enabled || !s.story_after_post) return;
  const m = await one<any>(`SELECT * FROM media_library WHERE id=$1`, [ci.media_id]);
  if (!m) return;
  const at = new Date(Date.now() + 30 * 60 * 1000);
  at.setSeconds(0, 0);
  await createScheduled(j.workspace_id, null, 'story', m, at.toISOString(), null);
});

// ---------------- Uç noktalar ----------------
async function saveUpload(ws: string, part: any, kind: 'image' | 'video') {
  const ext = kind === 'image' ? '.jpg' : path.extname(part.filename).toLowerCase() === '.mov' ? '.mov' : '.mp4';
  const dir = path.join(config.storageDir, ws, 'library');
  await fsp.mkdir(dir, { recursive: true });
  const key = path.join(ws, 'library', `${crypto.randomUUID()}${ext}`);
  const dest = path.join(config.storageDir, key);
  await new Promise<void>((res, rej) => part.file.pipe(fs.createWriteStream(dest)).on('finish', () => res()).on('error', rej));
  if (part.file.truncated) {
    await fsp.rm(dest, { force: true });
    throw new HttpError(413, `Dosya ${MAX_VIDEO_MB} MB sınırını aşıyor.`, 'TOO_LARGE');
  }
  const head = Buffer.alloc(12);
  const fd = await fsp.open(dest, 'r');
  await fd.read(head, 0, 12, 0);
  await fd.close();
  const ok = kind === 'image' ? head[0] === 0xff && head[1] === 0xd8 : head.subarray(4, 8).toString() === 'ftyp';
  if (!ok) {
    await fsp.rm(dest, { force: true });
    throw bad(kind === 'image' ? 'Görsel JPG olarak gelmedi; tekrar deneyin.' : 'Dosya geçerli bir MP4/MOV videosu değil.');
  }
  return key;
}

const exists = (k?: string | null) => (k ? fsp.stat(path.join(config.storageDir, k)).then(() => true, () => false) : Promise.resolve(false));

export async function registerAutopost(app: FastifyInstance) {
  startTicker();

  app.get('/api/ws/autopost', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const s = await settings(ctx.workspaceId);
    const lib = await q<any>(`SELECT * FROM media_library WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 200`, [ctx.workspaceId]);
    const items = await q<any>(
      `SELECT c.id, c.title, c.body caption, c.status, c.media_kind, c.media_keys, c.scheduled_at, c.ig_media_id,
              (SELECT row_to_json(j) FROM (SELECT status, error FROM ig_publish_jobs WHERE content_item_id=c.id) j) job
         FROM content_items c WHERE c.workspace_id=$1 AND c.format='autopost'
          AND (c.scheduled_at > now() - interval '3 days' OR c.status IN ('scheduled','approved'))
        ORDER BY c.scheduled_at ASC LIMIT 80`,
      [ctx.workspaceId],
    );
    const week = await one<any>(
      `SELECT count(*) FILTER (WHERE media_kind='reels')::int reels, count(*) FILTER (WHERE media_kind='image')::int posts, count(*) FILTER (WHERE media_kind='story')::int stories
         FROM content_items WHERE workspace_id=$1 AND format='autopost' AND status='published' AND scheduled_at > now() - interval '7 days'`,
      [ctx.workspaceId],
    );
    return {
      settings: s,
      instagram: await igConnected(ctx.workspaceId),
      week,
      library: await Promise.all(
        lib.map(async (m) => ({
          id: m.id, kind: m.kind, name: m.name, note: m.note, used_count: m.used_count, story_used_count: m.story_used_count, created_at: m.created_at,
          preview: (await exists(m.key)) ? signedMediaUrl(m.kind === 'image' ? m.key : m.key, 2 * 3600) : null,
        })),
      ),
      items: await Promise.all(
        items.map(async (i) => ({ ...i, preview: i.media_keys?.[0] && (await exists(i.media_keys[0])) ? signedMediaUrl(i.media_keys[0], 2 * 3600) : null, media_keys: undefined })),
      ),
    };
  });

  app.put('/api/ws/autopost/settings', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const b = z.object({
      enabled: z.boolean(),
      reels_per_week: z.number().int().min(0).max(21),
      posts_per_week: z.number().int().min(0).max(21),
      stories_per_day: z.number().int().min(0).max(6),
      post_times: z.array(z.string().regex(HHMM, 'Saat SS:DD biçiminde olmalı')).max(4),
      story_times: z.array(z.string().regex(HHMM, 'Saat SS:DD biçiminde olmalı')).max(6),
      story_after_post: z.boolean(),
      reuse_media: z.boolean(),
      caption_note: z.string().trim().max(600).nullable().optional(),
    }).parse(req.body);
    await settings(ctx.workspaceId);
    await q(
      `UPDATE autopost_settings SET enabled=$2, reels_per_week=$3, posts_per_week=$4, stories_per_day=$5, post_times=$6, story_times=$7, story_after_post=$8, reuse_media=$9, caption_note=$10, updated_at=now() WHERE workspace_id=$1`,
      [ctx.workspaceId, b.enabled, b.reels_per_week, b.posts_per_week, b.stories_per_day, [...new Set(b.post_times)].sort(), [...new Set(b.story_times)].sort(), b.story_after_post, b.reuse_media, b.caption_note || null],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'autopost.settings', meta: { enabled: b.enabled } });
    let plan = null;
    if (b.enabled) plan = await planWorkspace(ctx.workspaceId, ctx.userId).catch((e) => ({ created: 0, errors: [String(e?.message ?? e)] }));
    return { ok: true, plan };
  });

  // Medya yükle: görsel (tarayıcıda JPG'ye çevrilmiş akış + hikâye sürümü) ya da video
  app.post('/api/ws/autopost/media', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    let feedKey: string | null = null, storyKey: string | null = null, videoKey: string | null = null;
    let name = '', note = '';
    try {
      for await (const part of (req as any).parts({ limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024, files: 2 } })) {
        if (part.type === 'file') {
          if (part.fieldname === 'video') {
            if (!['.mp4', '.mov'].includes(path.extname(part.filename).toLowerCase())) throw bad('Video için MP4 veya MOV yükleyin.');
            videoKey = await saveUpload(ctx.workspaceId, part, 'video');
            name = name || part.filename;
          } else if (part.fieldname === 'image') feedKey = await saveUpload(ctx.workspaceId, part, 'image');
          else if (part.fieldname === 'story') storyKey = await saveUpload(ctx.workspaceId, part, 'image');
          else part.file.resume();
        } else if (part.fieldname === 'name') name = String(part.value).slice(0, 200);
        else if (part.fieldname === 'note') note = String(part.value).slice(0, 500);
      }
    } catch (e) {
      for (const k of [feedKey, storyKey, videoKey]) if (k) await fsp.rm(path.join(config.storageDir, k), { force: true }).catch(() => {});
      throw e;
    }
    if (!feedKey && !videoKey) throw bad('Görsel ya da video seçilmedi.');
    const r = await one<any>(
      `INSERT INTO media_library(workspace_id,kind,key,story_key,name,note,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.workspaceId, videoKey ? 'video' : 'image', videoKey ?? feedKey, videoKey ? null : storyKey, name || null, note || null, ctx.userId],
    );
    return { id: r.id };
  });

  app.patch('/api/ws/autopost/media/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = z.object({ note: z.string().trim().max(500) }).parse(req.body);
    const r = await one(`UPDATE media_library SET note=$3 WHERE id=$1 AND workspace_id=$2 RETURNING id`, [idParam(req), ctx.workspaceId, b.note || null]);
    if (!r) throw notFound();
    return { ok: true };
  });

  app.delete('/api/ws/autopost/media/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const busy = await one(`SELECT 1 FROM content_items WHERE media_id=$1 AND status IN ('approved','scheduled')`, [id]);
    if (busy) throw bad('Bu medya planlı bir paylaşımda kullanılıyor. Önce o paylaşımı iptal edin.');
    const r = await one<any>(`DELETE FROM media_library WHERE id=$1 AND workspace_id=$2 RETURNING key, story_key`, [id, ctx.workspaceId]);
    if (!r) throw notFound();
    // Yayımlanmış paylaşımlar dosyaya artık ihtiyaç duymaz; planlı olan yok
    for (const k of [r.key, r.story_key]) if (k) await fsp.rm(path.join(config.storageDir, k), { force: true }).catch(() => {});
    return { ok: true };
  });

  app.post('/api/ws/autopost/run', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    if (!(await igConnected(ctx.workspaceId))) throw bad('Önce bu markanın Instagram hesabını bağlayın.');
    const r = await planWorkspace(ctx.workspaceId, ctx.userId);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'autopost.run', meta: r });
    return r;
  });

  // Planlı paylaşımın açıklamasını yayından önce değiştir
  app.patch('/api/ws/autopost/item/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const b = z.object({ caption: z.string().trim().min(1).max(2200) }).parse(req.body);
    const r = await one(`UPDATE content_items SET body=$3, updated_at=now() WHERE id=$1 AND workspace_id=$2 AND format='autopost' AND status IN ('approved','scheduled') RETURNING id`, [id, ctx.workspaceId, b.caption]);
    if (!r) throw bad('Yalnızca henüz yayımlanmamış paylaşım düzenlenebilir.');
    await q(`UPDATE ig_publish_jobs SET caption=$2, updated_at=now() WHERE content_item_id=$1 AND status='queued' AND media_kind<>'story'`, [id, b.caption]);
    return { ok: true };
  });

  // Açıklamayı yapay zekâya yeniden yazdır
  app.post('/api/ws/autopost/item/:id/rewrite', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const c = await one<any>(`SELECT c.*, m.name mname, m.note mnote FROM content_items c LEFT JOIN media_library m ON m.id=c.media_id WHERE c.id=$1 AND c.workspace_id=$2 AND c.format='autopost' AND c.status IN ('approved','scheduled')`, [id, ctx.workspaceId]);
    if (!c) throw bad('Yalnızca henüz yayımlanmamış paylaşım yeniden yazılabilir.');
    if (c.media_kind === 'story') throw bad('Hikâyelerde açıklama metni yok.');
    const s = await settings(ctx.workspaceId);
    const caption = await writeCaption(ctx.workspaceId, c.media_kind, { name: c.mname, note: c.mnote }, s.caption_note);
    await q(`UPDATE content_items SET body=$2, updated_at=now() WHERE id=$1`, [id, caption]);
    await q(`UPDATE ig_publish_jobs SET caption=$2, updated_at=now() WHERE content_item_id=$1 AND status='queued'`, [id, caption]);
    return { caption };
  });

  // Planlı paylaşımı iptal et (medya kütüphanede kalır)
  app.delete('/api/ws/autopost/item/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const job = await one<any>(`SELECT status FROM ig_publish_jobs WHERE content_item_id=$1`, [id]);
    if (job && !['queued', 'failed'].includes(job.status)) throw bad('Paylaşım şu anda Instagram\'a gönderiliyor; iptal edilemez.');
    // Kayıt "iptal" olarak kalır ki planlayıcı aynı saati yeniden doldurmasın
    const r = await one<any>(
      `UPDATE content_items SET status='draft', auto_publish=false, updated_at=now() WHERE id=$1 AND workspace_id=$2 AND format='autopost' AND status IN ('approved','scheduled','failed') RETURNING media_id, media_kind`,
      [id, ctx.workspaceId],
    );
    if (!r) throw bad('Yayımlanmış paylaşım iptal edilemez.');
    await q(`DELETE FROM ig_publish_jobs WHERE content_item_id=$1 AND status IN ('queued','failed')`, [id]);
    if (r.media_id)
      await q(`UPDATE media_library SET ${r.media_kind === 'story' ? 'story_used_count=greatest(story_used_count-1,0)' : 'used_count=greatest(used_count-1,0)'} WHERE id=$1`, [r.media_id]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'autopost.cancel', targetId: id });
    return { ok: true };
  });
}
