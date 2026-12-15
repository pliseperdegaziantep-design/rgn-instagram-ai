// Çapraz paylaşım: Instagram'a planlanan Reels aynı saatte Facebook Sayfası, YouTube Shorts ve TikTok'a da gönderilir.
// Her platform ayrı iş: biri başarısız olursa diğerleri etkilenmez. Sonucu belirsiz adım körlemesine tekrarlanmaz.
import { ensurePlatformSeo, platformText } from './platformseo.js';
import { captionOf } from './caption.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { q, one } from './db.js';
import { config } from './config.js';
import { decrypt } from './http.js';
import { enqueue, registerJob } from './jobs.js';
import * as G from './meta/graph.js';
import { signedMediaUrl } from './meta/instagram.js';
import { accessToken, ext } from './integrations/external.js';
import { threadsStep, pinterestStep, xStep, extraTargets, IMAGE_OK } from './integrations/socialx.js';

export type Platform = 'facebook' | 'youtube' | 'tiktok' | 'threads' | 'pinterest' | 'x';
export const PLATFORM_NAMES: Record<Platform, string> = { facebook: 'Facebook', youtube: 'YouTube Shorts', tiktok: 'TikTok', threads: 'Threads', pinterest: 'Pinterest', x: 'X' };

/** Bu çalışma alanında paylaşım yapılabilecek platformlar (bağlı ve yayın izni olan) */
export async function crossPostTargets(ws: string): Promise<Platform[]> {
  const out: Platform[] = [];
  const fb = await one<any>(
    `SELECT 1 FROM ig_accounts a JOIN connections c ON c.id=a.connection_id WHERE a.workspace_id=$1 AND c.status='connected' AND 'pages_manage_posts' = ANY(c.scopes) LIMIT 1`,
    [ws],
  );
  // Ferhat (26.11.2026): Facebook'a ayrıca paylaşma — Instagram, bağlı Facebook sayfasına zaten kendisi paylaşıyor (çift paylaşım olmasın).
  void fb;
  const yt = await one<any>(`SELECT 1 FROM connections WHERE workspace_id=$1 AND provider='youtube' AND status='connected' LIMIT 1`, [ws]);
  if (yt) out.push('youtube');
  const tk = await one<any>(`SELECT 1 FROM connections WHERE workspace_id=$1 AND provider='tiktok' AND status='connected' AND 'video.publish' = ANY(scopes) LIMIT 1`, [ws]);
  if (tk) out.push('tiktok');
  for (const p of await extraTargets(ws)) out.push(p as Platform);
  return out;
}

/** Instagram yayını kuyruğa alındığında çağrılır */
/** only: yalnızca bu platformlar (ör. fotoğraf gönderisi için Threads/Pinterest/X) */
export async function queueCrossPosts(ws: string, contentId: string, publishAt: string, only?: string[]) {
  const c = await one<any>(`SELECT cross_post, platforms FROM content_items WHERE id=$1`, [contentId]);
  if (c && c.cross_post === false) return [];
  // Video merkezinde platform seçildiyse yalnızca onlara gönder
  const targets = (await crossPostTargets(ws)).filter((p) => (!Array.isArray(c?.platforms) || c.platforms.includes(p)) && (!only || only.includes(p)));
  const delay = Math.max(0, Math.floor((new Date(publishAt).getTime() - Date.now()) / 1000));
  for (const p of targets) {
    const j = await one<any>(
      `INSERT INTO social_publish_jobs(workspace_id,content_item_id,platform,publish_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT (content_item_id,platform) DO UPDATE SET publish_at=EXCLUDED.publish_at, status='queued', state='{}', error=NULL, updated_at=now()
       WHERE social_publish_jobs.status IN ('queued','failed') RETURNING id`,
      [ws, contentId, p, publishAt],
    );
    if (j) await enqueue('social_publish', { jobId: j.id }, { workspaceId: ws, key: `social:${j.id}:${Date.now()}`, delaySec: delay, maxAttempts: 3 });
  }
  return targets;
}

/** Instagram yayın saati değişince diğer platformların saatini de taşı */
export async function rescheduleCrossPosts(ws: string, contentId: string, at: string) {
  const rows = await q<any>(`UPDATE social_publish_jobs SET publish_at=$3, updated_at=now() WHERE content_item_id=$1 AND workspace_id=$2 AND status='queued' RETURNING id`, [contentId, ws, at]);
  const delay = Math.max(0, Math.floor((new Date(at).getTime() - Date.now()) / 1000));
  for (const r of rows) await enqueue('social_publish', { jobId: r.id }, { workspaceId: ws, key: `social:${r.id}:${Date.now()}`, delaySec: delay, maxAttempts: 3 });
}

class PublishError extends Error {
  constructor(message: string, public retry = false) {
    super(message);
  }
}

async function jfetch(url: string, init: RequestInit = {}, timeoutMs = 60000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return { res, data };
  } catch (e: any) {
    throw new PublishError(e?.name === 'AbortError' ? 'Zaman aşımı' : 'Sunucuya ulaşılamadı', true);
  } finally {
    clearTimeout(t);
  }
}
const errMsg = (data: any, status: number) =>
  String(data?.error?.message ?? data?.error_description ?? (typeof data?.error === 'string' ? data.error : '') ?? `HTTP ${status}`).slice(0, 300) || `HTTP ${status}`;

function videoPath(key: string) {
  const full = path.resolve(config.storageDir, key);
  if (!full.startsWith(path.resolve(config.storageDir) + path.sep) || !fs.existsSync(full)) throw new PublishError('Video dosyası sunucuda bulunamadı.');
  return full;
}
const mime = (key: string) => (key.endsWith('.mov') ? 'video/quicktime' : 'video/mp4');

// ---------------- Facebook Sayfası (Reels) ----------------
async function facebookStep(j: any, c: any): Promise<'again' | string> {
  const a = await one<any>(`SELECT a.page_id, a.page_token_enc FROM ig_accounts a JOIN connections cn ON cn.id=a.connection_id WHERE a.workspace_id=$1 AND cn.status='connected' ORDER BY a.created_at LIMIT 1`, [j.workspace_id]);
  if (!a) throw new PublishError('Bağlı Facebook Sayfası yok (Instagram bağlantısı üzerinden gelir).');
  const token = decrypt(a.page_token_enc);
  const st = j.state ?? {};
  try {
    if (!st.video_id) {
      const s = await G.fbReelStart(a.page_id, token);
      await saveState(j.id, { video_id: s.video_id, upload_url: s.upload_url });
      return 'again';
    }
    if (!st.uploaded) {
      await G.fbReelUploadFile(st.upload_url, token, await fsp.readFile(videoPath(c.video_key)));
      await saveState(j.id, { ...st, uploaded: true });
      return 'again';
    }
    if (!st.finished) {
      // Sonucu belirsiz kalırsa tekrar "finish" göndermemek için önce işaretle
      await saveState(j.id, { ...st, finished: true });
      await G.fbReelFinish(a.page_id, token, st.video_id, (await platformText(c, 'facebook')).slice(0, 2200));
      return st.video_id;
    }
    return st.video_id;
  } catch (e: any) {
    if (e instanceof G.GraphError) {
      if (e.isRateLimit) throw new PublishError('Facebook sınırına ulaşıldı; daha sonra denenecek.', true);
      if (e.isAuth) throw new PublishError('Facebook bağlantısının süresi doldu. Instagram sayfasından yeniden bağlayın.');
      if (e.code === 10 || e.code === 200) throw new PublishError('Facebook Sayfasına paylaşım izni (pages_manage_posts) yok. Instagram\'ı "Yeniden bağla" ile bağlayıp izni onaylayın.');
      if (e.status >= 500 || e.status === 0) throw new PublishError(e.message, true);
      throw new PublishError(`Facebook reddetti: ${e.message}`);
    }
    throw e;
  }
}

// ---------------- YouTube Shorts ----------------
function ytTitle(c: any) {
  const base = String(c.title ?? '').replace(/^Tutmuş · (Hafta \d+ · )?\d+ · /, '').trim() || captionOf(c.body).split('\n')[0];
  const t = base.slice(0, 90);
  return /#shorts/i.test(t) ? t : `${t} #Shorts`;
}
async function youtubeStep(j: any, c: any): Promise<'again' | string> {
  const conn = await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider='youtube' AND status='connected' LIMIT 1`, [j.workspace_id]);
  if (!conn) throw new PublishError('YouTube bağlı değil.');
  const tok = await accessToken(conn).catch((e: any) => {
    throw new PublishError(e?.auth ? 'YouTube bağlantısının süresi doldu; yeniden bağlayın.' : String(e?.message ?? e), !e?.auth);
  });
  const st = j.state ?? {};
  const file = videoPath(c.video_key);
  const size = (await fsp.stat(file)).size;
  if (!st.session) {
    const meta = {
      snippet: await (async () => {
        const s = await ensurePlatformSeo(c.id).catch(() => null);
        const y = s?.youtube;
        const title = y?.title ? (/#shorts/i.test(y.title) ? y.title : `${y.title.slice(0, 90)} #Shorts`) : ytTitle(c);
        return { title: title.slice(0, 100), description: (y?.description || captionOf(c.body)).slice(0, 4900), ...(y?.tags?.length ? { tags: y.tags } : {}), categoryId: '26', defaultLanguage: 'tr', defaultAudioLanguage: 'tr' };
      })(),
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    };
    const { res, data } = await jfetch(`${env('YT_UPLOAD_BASE', 'https://www.googleapis.com/upload/youtube/v3')}/videos?uploadType=resumable&part=snippet,status`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(size), 'x-upload-content-type': mime(c.video_key) },
      body: JSON.stringify(meta),
    });
    const loc = res.headers.get('location');
    if (!res.ok || !loc) throw new PublishError(`YouTube yükleme başlatılamadı: ${errMsg(data, res.status)}`, res.status >= 500);
    await saveState(j.id, { session: loc });
    return 'again';
  }
  // Oturum varsa önce ne kadar yüklendiğini sor (yarım kalan yüklemeyi baştan göndermemek için)
  const probe = await jfetch(st.session, { method: 'PUT', headers: { authorization: `Bearer ${tok}`, 'content-range': `bytes */${size}` } });
  if (probe.res.status === 200 || probe.res.status === 201) return String(probe.data.id ?? '');
  let start = 0;
  if (probe.res.status === 308) {
    const r = probe.res.headers.get('range');
    if (r) start = Number(r.split('-')[1]) + 1;
  } else if (probe.res.status === 404 || probe.res.status === 410) {
    await saveState(j.id, {});
    throw new PublishError('YouTube yükleme oturumu sona erdi; yeniden başlatılacak.', true);
  }
  const buf = await fsp.readFile(file);
  const { res, data } = await jfetch(
    st.session,
    { method: 'PUT', headers: { authorization: `Bearer ${tok}`, 'content-type': mime(c.video_key), 'content-range': `bytes ${start}-${size - 1}/${size}` }, body: buf.subarray(start) },
    10 * 60000,
  );
  if (res.status === 200 || res.status === 201) return String(data.id ?? '');
  if (res.status === 308 || res.status >= 500) throw new PublishError('YouTube yüklemesi yarım kaldı; devam edilecek.', true);
  throw new PublishError(`YouTube reddetti: ${errMsg(data, res.status)}`);
}

// ---------------- TikTok (Content Posting API, doğrudan paylaşım) ----------------
async function tiktokStep(j: any, c: any): Promise<'again' | string> {
  const conn = await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider='tiktok' AND status='connected' LIMIT 1`, [j.workspace_id]);
  if (!conn) throw new PublishError('TikTok bağlı değil.');
  const tok = await accessToken(conn).catch((e: any) => {
    throw new PublishError(e?.auth ? 'TikTok bağlantısının süresi doldu; yeniden bağlayın.' : String(e?.message ?? e), !e?.auth);
  });
  const api = ext.tiktok.apiBase();
  const H = { authorization: `Bearer ${tok}`, 'content-type': 'application/json; charset=UTF-8' };
  const st = j.state ?? {};
  const tkErr = (data: any) => (data?.error?.code && data.error.code !== 'ok' ? data.error : null);
  // Denetimden geçmemiş uygulama herkese açık paylaşamaz: video TikTok gelen kutusuna TASLAK olarak gönderilir,
  // hesap sahibi TikTok uygulamasında açıklamayı yapıştırıp tek dokunuşla herkese açık paylaşır.
  const audited = process.env.TIKTOK_AUDITED === 'true';
  if (!st.publish_id && !audited) {
    const file = videoPath(c.video_key);
    const size = (await fsp.stat(file)).size;
    const init = await jfetch(`${api}/post/publish/inbox/video/init/`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: size, ...tkChunks(size) } }),
    });
    if (!init.res.ok || tkErr(init.data)) throw new PublishError(`TikTok taslak gönderimi başlatılamadı (${tkErr(init.data)?.code ?? init.res.status}): ${tkErr(init.data)?.message ?? init.res.status}`, init.res.status >= 500 || tkErr(init.data)?.code === 'rate_limit_exceeded');
    await saveState(j.id, { publish_id: init.data.data.publish_id, upload_url: init.data.data.upload_url, mode: 'inbox' });
    return 'again';
  }
  if (!st.publish_id) {
    const ci = await jfetch(`${api}/post/publish/creator_info/query/`, { method: 'POST', headers: H, body: '{}' });
    if (!ci.res.ok || tkErr(ci.data)) throw new PublishError(`TikTok hesap bilgisi alınamadı: ${tkErr(ci.data)?.message ?? ci.res.status}`, ci.res.status >= 500);
    const opts: string[] = ci.data?.data?.privacy_level_options ?? [];
    // Denetimden geçmemiş uygulamada TikTok yalnızca SELF_ONLY'ye izin verir
    const audited = process.env.TIKTOK_AUDITED === 'true';
    const privacy = audited && opts.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : opts.includes('SELF_ONLY') ? 'SELF_ONLY' : opts[0];
    if (!privacy) throw new PublishError('TikTok bu hesap için paylaşım seçeneği döndürmedi.');
    const file = videoPath(c.video_key);
    const size = (await fsp.stat(file)).size;
    const init = await jfetch(`${api}/post/publish/video/init/`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        post_info: { title: (await platformText(c, 'tiktok')).slice(0, 2200), privacy_level: privacy, disable_duet: false, disable_comment: false, disable_stitch: false },
        source_info: { source: 'FILE_UPLOAD', video_size: size, ...tkChunks(size) },
      }),
    });
    if (tkErr(init.data)?.code === 'unaudited_client_can_only_post_to_private_accounts') throw new PublishError('TikTok: uygulama denetimi bitene kadar yalnızca GİZLİ hesaba paylaşım yapılabiliyor. TikTok > Profil > Ayarlar > Gizlilik > "Gizli hesap" açıp tekrar deneyin ya da denetim onayını bekleyin.');
    if (!init.res.ok || tkErr(init.data)) throw new PublishError(`TikTok paylaşımı başlatılamadı (${tkErr(init.data)?.code ?? init.res.status}): ${tkErr(init.data)?.message ?? init.res.status}`, init.res.status >= 500 || tkErr(init.data)?.code === 'rate_limit_exceeded');
    await saveState(j.id, { publish_id: init.data.data.publish_id, upload_url: init.data.data.upload_url, privacy });
    return 'again';
  }
  if (!st.uploaded) {
    const file = videoPath(c.video_key);
    const buf = await fsp.readFile(file);
    const { chunk_size, total_chunk_count } = tkChunks(buf.length);
    for (let i = st.next_chunk ?? 0; i < total_chunk_count; i++) {
      const start = i * chunk_size;
      const end = i === total_chunk_count - 1 ? buf.length - 1 : start + chunk_size - 1;
      const up = await jfetch(st.upload_url, { method: 'PUT', headers: { 'content-type': mime(c.video_key), 'content-range': `bytes ${start}-${end}/${buf.length}` }, body: buf.subarray(start, end + 1) }, 10 * 60000);
      if (!up.res.ok) throw new PublishError(`TikTok video yüklemesi başarısız (${up.res.status}).`, up.res.status >= 500);
      await saveState(j.id, { ...st, next_chunk: i + 1 });
    }
    await saveState(j.id, { ...st, next_chunk: total_chunk_count, uploaded: true });
    return 'again';
  }
  const s = await jfetch(`${api}/post/publish/status/fetch/`, { method: 'POST', headers: H, body: JSON.stringify({ publish_id: st.publish_id }) });
  if (!s.res.ok || tkErr(s.data)) throw new PublishError(`TikTok durum sorgusu hata verdi (${tkErr(s.data)?.code ?? s.res.status}).`, s.res.status >= 500 || s.res.status === 429);
  const status = s.data?.data?.status;
  if (st.mode === 'inbox' && (status === 'SEND_TO_USER_INBOX' || status === 'PUBLISH_COMPLETE')) {
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link) VALUES ($1,'publish_draft',$2,$3,$4)`, [
      j.workspace_id, 'TikTok taslağı hazır: uygulamadan paylaşın',
      `TikTok uygulamasında bildirimlere/gelen kutusuna düşen taslağı açın, açıklamayı yapıştırıp "Paylaş"a basın. Açıklama (SEO): ${(await platformText(c, 'tiktok')).slice(0, 1500)}`,
      '/videolar',
    ]).catch(() => {});
    return `taslak:${st.publish_id}`;
  }
  if (status === 'PUBLISH_COMPLETE') return String(s.data.data.publicaly_available_post_id?.[0] ?? st.publish_id) + (st.privacy === 'SELF_ONLY' ? ' (yalnızca ben)' : '');
  if (status === 'FAILED') throw new PublishError(`TikTok videoyu işleyemedi: ${s.data?.data?.fail_reason ?? 'bilinmeyen neden'}`);
  return 'again';
}

/** TikTok parça kuralı: 64 MB'a kadar tek parça; üstünde 10 MB'lık parçalar, kalan son parçaya eklenir */
function tkChunks(size: number) {
  if (size <= 64 * 1024 * 1024) return { chunk_size: size, total_chunk_count: 1 };
  const chunk = 10 * 1024 * 1024;
  return { chunk_size: chunk, total_chunk_count: Math.floor(size / chunk) };
}
function env(k: string, d: string) {
  return process.env[k] ?? d;
}
async function saveState(id: string, state: any) {
  await q(`UPDATE social_publish_jobs SET state=$2, status='processing', updated_at=now() WHERE id=$1`, [id, JSON.stringify(state)]);
}

export async function runSocialJob(jobId: string) {
  const j = await one<any>(`SELECT * FROM social_publish_jobs WHERE id=$1`, [jobId]);
  if (!j || ['published', 'failed', 'awaiting_user'].includes(j.status)) return;
  if (j.status === 'queued' && new Date(j.publish_at).getTime() > Date.now() + 30000) return; // tarih ileri alınmış
  // Facebook paylaşımı kapalı: henüz gönderilmemiş eski Facebook işlerini sil
  if (j.platform === 'facebook' && !j.external_id) { await q(`DELETE FROM social_publish_jobs WHERE id=$1`, [jobId]); return; }
  const c = await one<any>(`SELECT id, title, body, video_key, media_keys, media_kind FROM content_items WHERE id=$1`, [j.content_item_id]);
  const next = (delaySec: number) => enqueue('social_publish', { jobId }, { workspaceId: j.workspace_id, key: `social:${jobId}:${Date.now()}`, delaySec, maxAttempts: 3 });
  const name = PLATFORM_NAMES[j.platform as Platform];
  try {
    let r: 'again' | string;
    if (IMAGE_OK.includes(j.platform)) {
      if (!c) throw new PublishError('İçerik bulunamadı.');
      const save = (state: any) => saveState(j.id, state);
      r = j.platform === 'threads' ? await threadsStep(j, c, save) : j.platform === 'pinterest' ? await pinterestStep(j, c, save) : await xStep(j, c, save);
    } else {
      if (!c?.video_key) throw new PublishError('İçeriğe video yüklenmemiş.');
      const step = j.platform === 'facebook' ? facebookStep : j.platform === 'youtube' ? youtubeStep : tiktokStep;
      r = await step(j, c);
    }
    if (r === 'again') {
      // Toplam bekleme sınırı: sonuç 2 saatte gelmezse sonsuz yoklama yerine görünür hata
      const startedAt = new Date(j.created_at ?? Date.now()).getTime();
      const since = Math.max(startedAt, new Date(j.publish_at ?? startedAt).getTime());
      if (Date.now() - since > 2 * 3600e3) throw new PublishError(`${name}: sonuç 2 saat içinde doğrulanamadı; platformda kontrol edin.`, false);
      return next(j.platform === 'facebook' || j.platform === 'youtube' ? 5 : 15);
    }
    // TikTok gelen kutusuna taslak teslimi yayın değildir: kullanıcı uygulamada "Paylaş"a basana kadar ayrı durum
    const st2 = String(r).startsWith('taslak:') ? 'awaiting_user' : 'published';
    await q(`UPDATE social_publish_jobs SET status=$3, external_id=$2, error=NULL, updated_at=now() WHERE id=$1`, [jobId, r, st2]);
  } catch (e: any) {
    const retry = typeof e?.retry === 'boolean' ? e.retry : true;
    const attempts = (j.attempts ?? 0) + 1;
    const msg = String(e?.message ?? e).slice(0, 300);
    if (retry && attempts < 6) {
      await q(`UPDATE social_publish_jobs SET attempts=$2, error=$3, updated_at=now() WHERE id=$1`, [jobId, attempts, msg]);
      return next(Math.min(3600, 120 * attempts));
    }
    await q(`UPDATE social_publish_jobs SET status='failed', attempts=$2, error=$3, updated_at=now() WHERE id=$1`, [jobId, attempts, msg]);
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link) VALUES ($1,'publish_failed',$2,$3,$4)`, [j.workspace_id, `${name} paylaşımı yapılamadı`, msg, `/icerik/${j.content_item_id}`]);
  }
}
registerJob('social_publish', async (p) => {
  await runSocialJob(p.jobId);
});
