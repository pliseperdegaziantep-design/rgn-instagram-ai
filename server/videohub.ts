// Video merkezi: ekip videoları tek yere yükler; onay yetkisi olan kişi seçtiği platformlara (Instagram, Facebook,
// YouTube Shorts, TikTok) hemen ya da ileri bir saatte paylaşır. Yükleme kendiliğinden yayın değildir; paylaşım her zaman
// "Paylaş" düğmesiyle insan onayıyla başlar.
import { captionOf } from './caption.js';
import type { FastifyInstance } from 'fastify';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one } from './db.js';
import { config } from './config.js';
import { wsAuth, bad, notFound, idParam } from './http.js';
import { audit } from './settings.js';
import { crossPostTargets, queueCrossPosts, type Platform } from './social.js';
import { queuePublish, signedMediaUrl } from './meta/instagram.js';
import { zonedToUtc } from './time.js';
import { chat, costUsd } from './ai/provider.js';
import { searchKnowledge } from './knowledge.js';
import { enqueue } from './jobs.js';

const MAX_CAPTION = 2200; // Instagram ve TikTok sınırı; YouTube aynı metni kullanır

function parseSeo(text: string): any | null {
  const tag = (n: string) => text.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`, 'i'))?.[1]?.trim();
  const t = tag('title'), d = tag('description');
  if (t && d) {
    const list = (v?: string) => (v ?? '').split(/[\n,]+|\s(?=#)/).map((x) => x.replace(/^[-•*\s]+/, '').trim()).filter(Boolean);
    return { title: t, description: d, hashtags: list(tag('hashtags')), keywords: list(tag('keywords')) };
  }
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try { return JSON.parse(text.slice(s, e + 1)); } catch { return null; }
}

const SEO_SYSTEM = `Sen Türkiye'de plise perde, sineklik ve cam balkon perdesi satan yerel bir işletmenin video SEO ve GEO (yapay zekâ arama motorlarında görünürlük) uzmanısın.
Görevin: verilen videonun mevcut paylaşım metnini ana referans alarak Instagram Reels, Facebook, YouTube Shorts ve TikTok'ta ortak kullanılacak UZUN bir açıklama ve içeriğe uygun bir başlık yazmak.

Kurallar:
- Gerçekler yalnızca verilen paylaşım metni, iç başlık ve marka bilgisinden gelir. Fiyat, indirim, garanti süresi, teslim süresi, adres gibi bilgileri girdide yoksa UYDURMA.
- Başlık: 55-90 karakter, doğal Türkçe, ana anahtar kelime başta (örn. "plise perde", "cam balkon plise", "sineklik"), uygunsa konum (Gaziantep / Türkiye geneli). Tıklama tuzağı, büyük harf bağırma, emoji yok.
- Açıklama: 1300-1800 karakter, düz metin. Yapı:
  1) İlk 150 karakter: ana anahtar kelimeyi içeren, videoda ne olduğunu söyleyen güçlü giriş (aramada görünen kısım).
  2) Videoda gösterilen ürün/uygulama ve faydaları: 2 kısa paragraf, doğal anahtar kelime çeşitleri (eş anlamlılar, uzun kuyruklu aramalar) zorlamadan.
  3) GEO bölümü: "Sık sorulanlar" başlığı altında 3 kısa soru-cevap. Cevaplar net, tek cümlelik, yapay zekâ asistanlarının alıntılayabileceği netlikte; yalnızca girdideki bilgilere dayanır, bilgi yoksa genel ve doğru ifadeler kullan (örn. "Ölçünüzü gönderin, size özel fiyat verelim").
  4) Hizmet bölgesi cümlesi (girdide geçen konumlar; yoksa "Gaziantep ve Türkiye geneline kargo" gibi genel ifade yalnızca marka bilgisinde varsa).
  5) Kısa eylem çağrısı: ölçü ve fiyat için mesaj/WhatsApp.
- Metin doğrudan müşteriye hitap eder; "paylaşım metni", "referans", "girdi" gibi iç ifadeleri asla kullanma.
- Emoji en fazla 3 tane. Paragraflar arasında boş satır bırak.
- Hashtag: 8-12 adet, Türkçe karakterli ve karaktersiz karışık, ürün + konum + genel (#pliseperde #cambalkon #gaziantep gibi). Açıklamanın içinde hashtag kullanma, ayrı ver.
- Anahtar kelimeler: 6-10 arama ifadesi.
Yanıtı yalnızca şu etiketlerle ver, başka hiçbir şey yazma:
<title>başlık</title>
<description>uzun açıklama</description>
<hashtags>#etiket1 #etiket2 ...</hashtags>
<keywords>ifade 1, ifade 2, ...</keywords>`;

/** Videonun güncel paylaşım metnini referans alarak SEO/GEO başlık ve uzun açıklama yazar, taslağa kaydeder. */
export async function generateVideoSeo(ws: string, id: string, note?: string) {
  const c = await one<any>(`SELECT id, title, body, status, seo FROM content_items WHERE id=$1 AND workspace_id=$2 AND format='video_post'`, [id, ws]);
  if (!c) throw notFound();
  if (!['draft', 'review', 'failed'].includes(c.status)) throw bad('Paylaşım sırasındaki veya yayımlanmış videonun metni değiştirilemez.');
  const { title, body, seo } = await writeSeo(ws, c.title, captionOf(c.body), note);
  const up = await one(
    `UPDATE content_items SET title=$3, body=$4, seo=$5, updated_at=now() WHERE id=$1 AND workspace_id=$2 AND status IN ('draft','review','failed') RETURNING id`,
    [id, ws, title, body, JSON.stringify(seo)],
  );
  if (!up) throw bad('Video bu sırada paylaşıma alındı; metin değiştirilmedi.');
  return { title, caption: body, seo };
}

/** Yüklemeden önce de kullanılan çekirdek: iç başlık + referans metinden SEO/GEO başlık ve paylaşım metni üretir (kaydetmez). */
export async function writeSeo(ws: string, innerTitle: string, refText: string, note?: string) {
  const c = { title: innerTitle, body: refText };
  const w = await one<any>(`SELECT name, timezone, monthly_token_limit, monthly_cost_limit_usd FROM workspaces WHERE id=$1`, [ws]);
  const used = await one<any>(
    `SELECT coalesce(sum(input_tokens+output_tokens),0) tok, coalesce(sum(cost_usd),0) cost FROM usage_events
      WHERE workspace_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2`,
    [ws, w.timezone ?? 'Europe/Istanbul'],
  );
  if (Number(used.tok) + 6000 > Number(w.monthly_token_limit)) throw bad('Aylık yapay zekâ token kotası doldu.');
  if (Number(used.cost) >= Number(w.monthly_cost_limit_usd)) throw bad('Aylık yapay zekâ maliyet tavanına ulaşıldı.');

  // Daha önce yapay zekâ yazdıysa, hashtag'leri ayıklanmış güncel metin referanstır
  const ref = String(c.body ?? '').replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '').trim();
  const chunks = await searchKnowledge(ws, `${c.title} ${ref}`.slice(0, 300), 4).catch(() => []);
  const today = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: w.timezone ?? 'Europe/Istanbul' });
  const user = [
    `Marka: ${w.name}`,
    `Bugün: ${today} (mevsime ve döneme uygun, güncel ifadeler kullan; tarih yazma)`,
    `İç başlık / dosya adı: ${c.title}`,
    `GÜNCEL PAYLAŞIM METNİ (ana referans):\n${ref || '(boş — iç başlıktan yola çık, genel ama doğru yaz)'}`,
    note ? `Ekipten ek not: ${note}` : '',
    chunks.length ? `Marka bilgisi:\n${chunks.map((k) => `- ${k.content.slice(0, 500)}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');

  let j: any = null;
  let last = '';
  for (let attempt = 0; attempt < 2 && !j; attempt++) {
    const r = await chat(SEO_SYSTEM, attempt ? user + '\n\nÖNEMLİ: Yalnızca <title>, <description>, <hashtags>, <keywords> etiketleriyle yanıt ver.' : user, );
    await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
      ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
    ]);
    last = r.text;
    j = parseSeo(r.text);
  }
  if (!j) {
    console.error('[videohub.seo] okunamayan yanıt:', last.slice(0, 600));
    throw bad(`Yapay zekâ yanıtı okunamadı; tekrar deneyin. (${last.length} karakter: ${last.slice(0, 80).replace(/\s+/g, ' ')})`);
  }
  const title = String(j.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const desc = String(j.description ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const tags = (Array.isArray(j.hashtags) ? j.hashtags : [])
    .map((t: any) => '#' + String(t).replace(/^#+/, '').replace(/\s+/g, ''))
    .filter((t: string) => t.length > 2)
    .slice(0, 12);
  const keywords = (Array.isArray(j.keywords) ? j.keywords : []).map((k: any) => String(k).trim()).filter(Boolean).slice(0, 10);
  if (title.length < 10 || desc.length < 300) throw bad('Yapay zekâ yeterli metin üretemedi; tekrar deneyin.');
  const tagLine = tags.join(' ');
  const room = MAX_CAPTION - (tagLine ? tagLine.length + 2 : 0);
  let body = desc.length > room ? desc.slice(0, desc.lastIndexOf(' ', room - 1)).trim() + '…' : desc;
  if (tagLine) body += `\n\n${tagLine}`;
  const seo = { title, keywords, hashtags: tags, generated_at: new Date().toISOString(), chars: body.length, pending: false, error: null };
  return { title, body, seo };
}

// Yüklemeden önce yazılan taslak metinler (yazım 30-90 sn sürer: başlat → yokla)
const drafts = new Map<string, { ws: string; at: number; done: boolean; error?: string; result?: any }>();
function sweepDrafts() {
  for (const [k, v] of drafts) if (Date.now() - v.at > 30 * 60e3) drafts.delete(k);
}

const ALL = ['instagram', 'facebook', 'youtube', 'tiktok', 'threads', 'pinterest', 'x'] as const;
type Any = (typeof ALL)[number];

async function targets(ws: string): Promise<Any[]> {
  const out: Any[] = [];
  const ig = await one<any>(`SELECT 1 FROM ig_accounts a JOIN connections c ON c.id=a.connection_id WHERE a.workspace_id=$1 AND c.status='connected' LIMIT 1`, [ws]);
  void ig; // Instagram ve Facebook'u Ferhat kendisi paylaşıyor: buradan yalnız diğer platformlar
  for (const p of await crossPostTargets(ws)) out.push(p);
  return out;
}

export async function registerVideoHub(app: FastifyInstance) {
  app.get('/api/ws/videohub', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const items = await q<any>(
      `SELECT c.id, c.title, c.body caption, c.status, c.video_key, c.scheduled_at, c.platforms, c.created_at, c.seo, u.name uploader,
              (SELECT row_to_json(j) FROM (SELECT status, error, publish_at FROM ig_publish_jobs WHERE content_item_id=c.id) j) ig,
              (SELECT coalesce(json_agg(json_build_object('platform',platform,'status',status,'error',error,'external_id',external_id)),'[]') FROM social_publish_jobs WHERE content_item_id=c.id) social
         FROM content_items c LEFT JOIN users u ON u.id=c.created_by
        WHERE c.workspace_id=$1 AND c.format='video_post' ORDER BY c.created_at DESC LIMIT 100`,
      [ctx.workspaceId],
    );
    return {
      targets: await targets(ctx.workspaceId),
      items: await Promise.all(items.map(async (i) => {
        const has = i.video_key ? await fsp.stat(path.join(config.storageDir, i.video_key)).then(() => true, () => false) : false;
        return { ...i, preview: has ? signedMediaUrl(i.video_key, 2 * 3600) : null, missing: !!i.video_key && !has, video_key: undefined };
      })),
    };
  });

  // Yüklemeden önce SEO metni: başlat (değiştir/geliştir için mevcut metin + not verilir)
  app.post('/api/ws/videohub/seo-draft', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = z.object({
      title: z.string().trim().min(2).max(200),
      ref: z.string().trim().max(4000).default(''),
      current: z.string().trim().max(4000).optional(),
      note: z.string().trim().max(500).optional(),
    }).parse(req.body);
    sweepDrafts();
    const key = crypto.randomUUID();
    drafts.set(key, { ws: ctx.workspaceId, at: Date.now(), done: false });
    const ref = b.current
      ? `${b.ref ? `Videoda olan: ${b.ref}\n\n` : ''}MEVCUT METİN (bunu geliştir; iyi kısımları koru):\n${b.current.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '')}`
      : b.ref;
    const note = b.note || (b.current ? 'Metni daha güçlü, daha akıcı ve aramalarda daha iyi bulunur hale getir.' : undefined);
    writeSeo(ctx.workspaceId, b.title, ref, note)
      .then((r) => drafts.set(key, { ws: ctx.workspaceId, at: Date.now(), done: true, result: r }))
      .catch((e) => drafts.set(key, { ws: ctx.workspaceId, at: Date.now(), done: true, error: String(e?.message ?? e).slice(0, 300) }));
    return { key };
  });
  app.get('/api/ws/videohub/seo-draft/:key', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const d = drafts.get(String((req.params as any).key));
    if (!d || d.ws !== ctx.workspaceId) throw notFound();
    return { done: d.done, error: d.error ?? null, result: d.result ?? null };
  });

  // 1. adım: kayıt oluştur (video ardından /api/ws/content/:id/video ile yüklenir)
  app.post('/api/ws/videohub', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = z.object({
      title: z.string().trim().min(2).max(200),
      caption: z.string().trim().max(2200).default(''),
      seo: z.record(z.string(), z.any()).optional(),
    }).parse(req.body);
    const r = await one<any>(
      `INSERT INTO content_items(workspace_id,title,format,channel,status,body,created_by,cross_post,seo) VALUES ($1,$2,'video_post','multi','draft',$3,$4,true,$5) RETURNING id`,
      [ctx.workspaceId, b.title, b.caption, ctx.userId, b.seo ? JSON.stringify({ ...b.seo, pending: false, error: null }) : null],
    );
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'videohub.create', targetId: r.id });
    return { id: r.id };
  });

  app.patch('/api/ws/videohub/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z.object({ title: z.string().trim().min(2).max(200).optional(), caption: z.string().trim().max(2200).optional() }).parse(req.body);
    const r = await one(`UPDATE content_items SET title=coalesce($3,title), body=coalesce($4,body), updated_at=now() WHERE id=$1 AND workspace_id=$2 AND format='video_post' AND status IN ('draft','review','failed') RETURNING id`, [
      id, ctx.workspaceId, b.title ?? null, b.caption ?? null,
    ]);
    if (!r) throw bad('Paylaşım sırasındaki veya yayımlanmış video düzenlenemez.');
    return { ok: true };
  });

  app.delete('/api/ws/videohub/:id', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const r = await one<any>(`DELETE FROM content_items WHERE id=$1 AND workspace_id=$2 AND format='video_post' AND status IN ('draft','review','failed') RETURNING video_key`, [id, ctx.workspaceId]);
    if (!r) throw bad('Yalnızca paylaşılmamış videolar silinebilir.');
    if (r.video_key) await fsp.rm(path.join(config.storageDir, r.video_key), { force: true }).catch(() => {});
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'videohub.delete', targetId: id });
    return { ok: true };
  });

  // SEO/GEO metni: mevcut paylaşım metnini referans alıp uzun açıklama + içeriğe uygun başlık yazar (yayın değildir)
  app.post('/api/ws/videohub/:id/seo', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z.object({ note: z.string().trim().max(500).optional() }).parse(req.body ?? {});
    // Yazım 30-90 sn sürebilir: arka planda çalışır, kart durumu yoklayarak günceller
    const st = await one(
      `UPDATE content_items SET seo = coalesce(seo,'{}'::jsonb) || jsonb_build_object('pending', true, 'started_at', now(), 'error', null)
        WHERE id=$1 AND workspace_id=$2 AND format='video_post' AND status IN ('draft','review','failed')
          AND NOT (coalesce(seo->>'pending','false')='true' AND (seo->>'started_at')::timestamptz > now() - interval '4 minutes') RETURNING id`,
      [id, ctx.workspaceId],
    );
    if (!st) throw bad('Bu video için metin zaten yazılıyor ya da video paylaşıma alınmış.');
    generateVideoSeo(ctx.workspaceId, id, b.note).catch(async (e) => {
      await q(`UPDATE content_items SET seo = coalesce(seo,'{}'::jsonb) || jsonb_build_object('pending', false, 'error', $2::text) WHERE id=$1`, [id, String(e?.message ?? e).slice(0, 300)]).catch(() => {});
    });
    return { started: true };
  });

  // Başarısız platform paylaşımlarını yeniden dene (aynı onaylı paylaşım; yeni platform eklemez)
  app.post('/api/ws/videohub/:id/retry', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const b = z.object({ platforms: z.array(z.enum(['facebook', 'youtube', 'tiktok', 'threads', 'pinterest', 'x'])).optional() }).parse(req.body ?? {});
    const rows = await q<any>(
      `UPDATE social_publish_jobs SET status='queued', state='{}'::jsonb, attempts=0, error=NULL, publish_at=now(), updated_at=now()
        WHERE content_item_id=$1 AND workspace_id=$2 AND status='failed' AND ($3::text[] IS NULL OR platform::text = ANY($3::text[])) RETURNING id, platform`,
      [id, ctx.workspaceId, b.platforms ?? null],
    );
    if (!rows.length) throw bad('Yeniden denenecek başarısız paylaşım yok.');
    for (const r of rows) await enqueue('social_publish', { jobId: r.id }, { workspaceId: ctx.workspaceId, key: `social:${r.id}:retry:${Date.now()}`, maxAttempts: 3 });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'videohub.retry', targetId: id, meta: { platforms: rows.map((r) => r.platform) } });
    return { retried: rows.map((r) => r.platform) };
  });

  // 2. adım: onaylı paylaşım (seçilen platformlar, hemen ya da planlı)
  app.post('/api/ws/videohub/:id/publish', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const b = z.object({
      platforms: z.array(z.enum(ALL)).min(1, 'En az bir platform seçin.'),
      local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
      timezone: z.string().max(64).optional(),
      caption: z.string().trim().max(2200).optional(),
      trial: z.boolean().optional(),
    }).parse(req.body);
    const c = await one<any>(`SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2 AND format='video_post'`, [id, ctx.workspaceId]);
    if (!c) throw notFound();
    if (!c.video_key) throw bad('Önce videoyu yükleyin.');
    if (!['draft', 'review', 'failed', 'approved'].includes(c.status)) throw bad('Bu video zaten paylaşım sırasında veya yayımlandı.');
    const avail = await targets(ctx.workspaceId);
    const missing = b.platforms.filter((p) => !avail.includes(p));
    if (missing.length) throw bad(`Bağlı olmayan platform: ${missing.join(', ')}`);
    const at = b.local ? zonedToUtc(b.local, b.timezone ?? ctx.timezone ?? 'Europe/Istanbul') : new Date().toISOString();
    // Video merkezinde platformlar elle seçilir: deneme yalnızca açıkça istenirse (yoksa hepsine aynı anda gider)
    await q(`UPDATE content_items SET status='approved', scheduled_at=$3, platforms=$4, body=coalesce($5,body), trial=$6, updated_at=now() WHERE id=$1 AND workspace_id=$2`, [
      id, ctx.workspaceId, at, b.platforms, b.caption ?? null, false, // deneme Reels kapalı: Instagram elle paylaşılıyor
    ]);
    let finalAt = at;
    if (b.platforms.includes('instagram')) {
      finalAt = (await queuePublish(ctx.workspaceId, ctx.userId, id)).publish_at; // diğer seçili platformları da aynı saate kuyruğa alır
    } else {
      await queueCrossPosts(ctx.workspaceId, id, at);
      await q(`UPDATE content_items SET status='scheduled' WHERE id=$1`, [id]);
    }
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'videohub.publish', targetId: id, meta: { platforms: b.platforms, at } });
    return { ok: true, publish_at: finalAt, moved: finalAt !== at };
  });
}

export type { Platform };
