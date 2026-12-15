// Threads, Pinterest ve X paylaşımı. Instagram'a planlanan içerik aynı saatte bu platformlara da gider.
// Her adım durumu kaydeder; sonucu belirsiz bir adım körlemesine tekrarlanmaz.
import { ensurePlatformSeo, platformText } from '../platformseo.js';
import { captionOf } from '../caption.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { one, q } from '../db.js';
import { config } from '../config.js';
import { signedMediaUrl } from '../meta/instagram.js';
import { accessToken, ext } from './external.js';

export class XStepError extends Error {
  constructor(message: string, public retry = false) {
    super(message);
  }
}
type Save = (state: any) => Promise<void>;
const isVid = (k: string) => /\.(mp4|mov)$/i.test(k);
const mime = (k: string) => (k.endsWith('.mov') ? 'video/quicktime' : k.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
function filePath(key: string) {
  const full = path.resolve(config.storageDir, key);
  if (!full.startsWith(path.resolve(config.storageDir) + path.sep) || !fs.existsSync(full)) throw new XStepError('Medya dosyası sunucuda bulunamadı.');
  return full;
}
async function jf(url: string, init: RequestInit = {}, ms = 60000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const text = await res.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
    return { res, data };
  } catch (e: any) {
    throw new XStepError(e?.name === 'AbortError' ? 'Zaman aşımı' : 'Sunucuya ulaşılamadı', true);
  } finally {
    clearTimeout(t);
  }
}
const em = (d: any, s: number) => String(d?.error?.message ?? d?.message ?? d?.detail ?? d?.title ?? d?.error_description ?? (typeof d?.error === 'string' ? d.error : '') ?? '').slice(0, 300) || `HTTP ${s}`;
async function conn(ws: string, provider: string) {
  const c = await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider=$2 AND status='connected' LIMIT 1`, [ws, provider]);
  if (!c) throw new XStepError(`${provider} bağlı değil.`);
  const tok = await accessToken(c).catch((e: any) => {
    throw new XStepError(e?.auth ? `${provider} bağlantısının süresi doldu; yeniden bağlayın.` : String(e?.message ?? e), !e?.auth);
  });
  return { c, tok };
}
/** Uzun Instagram açıklamasını kısa platformlara uyarlar: hashtag'ler en fazla `tags` tane, metin `max` karakter */
export function shortText(body: string, max: number, tags = 2) {
  const all = String(body ?? '').replace(/\r/g, '');
  const hashtags = [...new Set(all.match(/#[\p{L}\p{N}_]+/gu) ?? [])].slice(0, tags).join(' ');
  let text = all.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const room = max - (hashtags ? hashtags.length + 2 : 0);
  if (text.length > room) text = text.slice(0, Math.max(0, text.lastIndexOf(' ', room - 1))).trim() + '…';
  return hashtags ? `${text}\n\n${hashtags}` : text;
}
function media(c: any): string[] {
  const keys: string[] = c.media_keys?.length ? c.media_keys : c.video_key ? [c.video_key] : [];
  if (!keys.length) throw new XStepError('İçerikte paylaşılacak görsel ya da video yok.');
  return keys;
}

// ---------------- Threads ----------------
export async function threadsStep(j: any, c: any, save: Save): Promise<'again' | string> {
  const { c: cn, tok } = await conn(j.workspace_id, 'threads');
  const uid = cn.config?.user_id;
  if (!uid) throw new XStepError('Threads hesap kimliği henüz alınmadı; Entegrasyonlar sayfasında "Şimdi senkronla"ya basın.', true);
  const api = `${ext.threads.apiBase()}/v1.0`;
  const st = j.state ?? {};
  const keys = media(c);
  if (!st.container) {
    const k = keys[0];
    const params: Record<string, string> = { text: shortText(await platformText(c, 'threads'), 480, 1), access_token: tok };
    if (isVid(k)) Object.assign(params, { media_type: 'VIDEO', video_url: signedMediaUrl(k) });
    else Object.assign(params, { media_type: 'IMAGE', image_url: signedMediaUrl(k) });
    const r = await jf(`${api}/${uid}/threads`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    if (!r.res.ok || !r.data.id) throw new XStepError(`Threads kapsayıcısı oluşturulamadı: ${em(r.data, r.res.status)}`, r.res.status >= 500);
    await save({ container: r.data.id, video: isVid(k) });
    return 'again';
  }
  if (!st.ready) {
    const s = await jf(`${api}/${st.container}?fields=status,error_message&access_token=${encodeURIComponent(tok)}`);
    const status = s.data?.status;
    if (status === 'ERROR' || status === 'EXPIRED') throw new XStepError(`Threads medyayı işleyemedi: ${s.data?.error_message ?? status}`);
    if (status !== 'FINISHED') return 'again';
    await save({ ...st, ready: true });
    return 'again';
  }
  if (st.publishing) {
    // Önceki yayın denemesinin sonucu belirsiz: çift gönderi riskine karşı tekrar gönderme
    const s = await jf(`${api}/${st.container}?fields=status&access_token=${encodeURIComponent(tok)}`);
    if (s.data?.status === 'PUBLISHED') return String(st.container);
    if (s.data?.status !== 'FINISHED') throw new XStepError(`Threads yayın durumu belirsiz (${s.data?.status ?? '?'}). Threads'te kontrol edin.`);
  }
  await save({ ...st, publishing: true });
  const p = await jf(`${api}/${uid}/threads_publish`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ creation_id: st.container, access_token: tok }).toString() });
  if (!p.res.ok || !p.data.id) throw new XStepError(`Threads paylaşımı yapılamadı: ${em(p.data, p.res.status)}`, false);
  return String(p.data.id);
}

// ---------------- Pinterest ----------------
export async function pinterestStep(j: any, c: any, save: Save): Promise<'again' | string> {
  const { c: cn, tok } = await conn(j.workspace_id, 'pinterest');
  const board = cn.config?.board_id;
  if (!board) throw new XStepError('Pinterest panosu seçilmedi; Entegrasyonlar sayfasından pano seçin.');
  const api = ext.pinterest.apiBase();
  const H = { authorization: `Bearer ${tok}`, 'content-type': 'application/json' };
  const st = j.state ?? {};
  const keys = media(c);
  const k = keys[0];
  // Pin bağlantısı: markanın site sohbet botuna izin verilen ilk site adresi (her marka kendi sitesine gider)
  const w = await one<any>(`SELECT allowed_origins FROM chat_widgets WHERE workspace_id=$1 AND cardinality(allowed_origins) > 0 LIMIT 1`, [j.workspace_id]).catch(() => null);
  const site = cn.config?.link || (w?.allowed_origins?.[0] ? String(w.allowed_origins[0]).replace(/\/$/, '') : '');
  const body = captionOf(c.body);
  const ps = (await ensurePlatformSeo(c.id).catch(() => null))?.pinterest;
  const title = (ps?.title || body.split('\n')[0].replace(/#[\p{L}\p{N}_]+/gu, '').trim() || c.title || '').slice(0, 100);
  const description = ps?.description ? ps.description.slice(0, 800) : shortText(body, 790, 6);
  const alt = ps?.alt ? { alt_text: ps.alt.slice(0, 500) } : {};
  let source: any;
  if (isVid(k)) {
    if (!st.media_id) {
      const reg = await jf(`${api}/media`, { method: 'POST', headers: H, body: JSON.stringify({ media_type: 'video' }) });
      if (!reg.res.ok || !reg.data.media_id) throw new XStepError(`Pinterest video kaydı açılamadı: ${em(reg.data, reg.res.status)}`, reg.res.status >= 500);
      const fd = new FormData();
      for (const [kk, v] of Object.entries(reg.data.upload_parameters ?? {})) fd.append(kk, String(v));
      fd.append('file', new Blob([await fsp.readFile(filePath(k))], { type: mime(k) }), path.basename(k));
      const up = await jf(reg.data.upload_url, { method: 'POST', body: fd }, 10 * 60000);
      if (!up.res.ok) throw new XStepError(`Pinterest video yüklemesi başarısız (${up.res.status}).`, up.res.status >= 500);
      await save({ media_id: reg.data.media_id });
      return 'again';
    }
    const s = await jf(`${api}/media/${st.media_id}`, { headers: H });
    if (s.data?.status === 'failed') throw new XStepError('Pinterest videoyu işleyemedi.');
    if (s.data?.status !== 'succeeded') return 'again';
    source = { source_type: 'video_id', media_id: st.media_id, cover_image_key_frame_time: 1 };
  } else {
    source = { source_type: 'image_url', url: signedMediaUrl(k) };
  }
  if (st.posting) throw new XStepError('Pinterest pini gönderildi ama sonucu alınamadı; çift pin olmaması için tekrar denenmedi. Pinterest\'te kontrol edin.');
  await save({ ...st, posting: true });
  const r = await jf(`${api}/pins`, { method: 'POST', headers: H, body: JSON.stringify({ board_id: board, title, description, ...alt, ...(site ? { link: site } : {}), media_source: source }) });
  if (!r.res.ok || !r.data.id) {
    await save({ ...st, posting: false });
    throw new XStepError(`Pinterest pini oluşturulamadı: ${em(r.data, r.res.status)}`, r.res.status >= 500 || r.res.status === 429);
  }
  return String(r.data.id);
}

// ---------------- X ----------------
export async function xStep(j: any, c: any, save: Save): Promise<'again' | string> {
  const { tok } = await conn(j.workspace_id, 'x');
  const api = ext.x.apiBase();
  const A = { authorization: `Bearer ${tok}` };
  const st = j.state ?? {};
  const keys = media(c);
  const k = keys[0];
  if (!st.media_id) {
    const buf = await fsp.readFile(filePath(k));
    if (!isVid(k)) {
      const fd = new FormData();
      fd.append('media', new Blob([buf], { type: 'image/jpeg' }), 'image.jpg');
      fd.append('media_category', 'tweet_image');
      const r = await jf(`${api}/2/media/upload`, { method: 'POST', headers: A, body: fd }, 5 * 60000);
      const id = r.data?.data?.id ?? r.data?.media_id_string;
      if (!r.res.ok || !id) throw new XStepError(`X görsel yüklemesi başarısız: ${em(r.data, r.res.status)}`, r.res.status >= 500 || r.res.status === 429);
      await save({ media_id: String(id), ready: true });
      return 'again';
    }
    const init = await jf(`${api}/2/media/upload/initialize`, { method: 'POST', headers: { ...A, 'content-type': 'application/json' }, body: JSON.stringify({ media_type: mime(k), total_bytes: buf.length, media_category: 'tweet_video' }) });
    const id = init.data?.data?.id;
    if (!init.res.ok || !id) throw new XStepError(`X video yüklemesi başlatılamadı: ${em(init.data, init.res.status)}`, init.res.status >= 500 || init.res.status === 429);
    const chunk = 4 * 1024 * 1024;
    for (let i = 0, seg = 0; i < buf.length; i += chunk, seg++) {
      const fd = new FormData();
      fd.append('media', new Blob([buf.subarray(i, i + chunk)], { type: 'application/octet-stream' }), 'chunk');
      fd.append('segment_index', String(seg));
      const ap = await jf(`${api}/2/media/upload/${id}/append`, { method: 'POST', headers: A, body: fd }, 5 * 60000);
      if (!ap.res.ok) throw new XStepError(`X video parçası yüklenemedi (${ap.res.status}).`, ap.res.status >= 500);
    }
    const fin = await jf(`${api}/2/media/upload/${id}/finalize`, { method: 'POST', headers: A });
    if (!fin.res.ok) throw new XStepError(`X video yüklemesi tamamlanamadı: ${em(fin.data, fin.res.status)}`, fin.res.status >= 500);
    const pi = fin.data?.data?.processing_info;
    await save({ media_id: String(id), ready: !pi || pi.state === 'succeeded' });
    return 'again';
  }
  if (!st.ready) {
    const s = await jf(`${api}/2/media/upload?command=STATUS&media_id=${st.media_id}`, { headers: A });
    const pi = s.data?.data?.processing_info;
    if (pi?.state === 'failed') throw new XStepError(`X videoyu işleyemedi: ${pi?.error?.message ?? ''}`);
    if (pi && pi.state !== 'succeeded') return 'again';
    await save({ ...st, ready: true });
    return 'again';
  }
  if (st.posting) throw new XStepError('X gönderisi gönderildi ama sonucu alınamadı; çift gönderi olmaması için tekrar denenmedi. X\'te kontrol edin.');
  await save({ ...st, posting: true });
  const r = await jf(`${api}/2/tweets`, { method: 'POST', headers: { ...A, 'content-type': 'application/json' }, body: JSON.stringify({ text: shortText(await platformText(c, 'x'), 270, 2), media: { media_ids: [st.media_id] } }) });
  if (!r.res.ok || !r.data?.data?.id) {
    await save({ ...st, posting: false });
    throw new XStepError(`X gönderisi yapılamadı: ${em(r.data, r.res.status)}`, r.res.status >= 500 || r.res.status === 429);
  }
  return String(r.data.data.id);
}

/** Bu platformlar fotoğraf gönderilerini de alabilir (Facebook/YouTube/TikTok yalnızca video) */
export const IMAGE_OK = ['threads', 'pinterest', 'x'];
export async function extraTargets(ws: string): Promise<string[]> {
  const rows = await q<any>(`SELECT provider, config FROM connections WHERE workspace_id=$1 AND provider IN ('threads','pinterest','x') AND status='connected'`, [ws]);
  return rows.filter((r) => r.provider !== 'pinterest' || r.config?.board_id).map((r) => r.provider);
}
