// Meta Graph API istemcisi (Instagram API with Facebook Login).
// Ayrıntılar ve kararlar: docs/04-instagram-arastirma.md
const env = process.env;

export const metaConfig = {
  appId: env.META_APP_ID ?? '',
  appSecret: env.META_APP_SECRET ?? '',
  verifyToken: env.META_VERIFY_TOKEN ?? '',
  version: env.META_GRAPH_VERSION ?? 'v26.0',
  graphBase: env.META_GRAPH_BASE ?? 'https://graph.facebook.com',
  oauthBase: env.META_OAUTH_BASE ?? 'https://www.facebook.com',
  scopes: [
    'instagram_basic',
    'instagram_manage_insights',
    'instagram_manage_comments',
    'instagram_content_publish',
    'instagram_manage_messages',
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_metadata',
    // Facebook Sayfasına Reels paylaşımı (çapraz paylaşım)
    'pages_manage_posts',
    // Facebook yorumlarını okuma/yanıtlama ve Messenger
    'pages_read_user_content',
    'pages_manage_engagement',
    'pages_messaging',
    // İşletme portföyüne ait Sayfalar /me/accounts'ta ancak bu izinle listelenir.
    'business_management',
  ],
};

export function metaConfigured() {
  return !!(metaConfig.appId && metaConfig.appSecret);
}

export class GraphError extends Error {
  constructor(message: string, public status: number, public code?: number, public subcode?: number, public type?: string) {
    super(message);
  }
  /** Token geçersiz/süresi dolmuş */
  get isAuth() {
    return this.code === 190 || this.status === 401;
  }
  get isRateLimit() {
    return [4, 17, 32, 613].includes(this.code ?? -1) || this.subcode === 2207042;
  }
}

async function call<T = any>(method: 'GET' | 'POST', path: string, params: Record<string, any> = {}, token?: string): Promise<T> {
  const url = new URL(path.startsWith('http') ? path : `${metaConfig.graphBase}/${metaConfig.version}${path}`);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (method === 'GET') url.searchParams.set(k, s);
    else body.set(k, s);
  }
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: method === 'POST' ? body : undefined, signal: ctl.signal });
  } catch (e: any) {
    throw new GraphError(e.name === 'AbortError' ? 'Meta API zaman aşımı' : 'Meta API erişilemedi', 0);
  } finally {
    clearTimeout(t);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error ?? {};
    throw new GraphError(e.message ?? `Meta API hatası (${res.status})`, res.status, e.code, e.error_subcode, e.type);
  }
  return data as T;
}

// ---------- OAuth ----------
export function authUrl(redirectUri: string, state: string) {
  const u = new URL(`${metaConfig.oauthBase}/${metaConfig.version}/dialog/oauth`);
  u.searchParams.set('client_id', metaConfig.appId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  u.searchParams.set('response_type', 'code');
  // Facebook Login for Business yapılandırması varsa izinler oradan gelir; yoksa klasik izin listesi
  if (env.META_CONFIG_ID) u.searchParams.set('config_id', env.META_CONFIG_ID);
  else u.searchParams.set('scope', (env.META_SCOPES ? env.META_SCOPES.split(',').map((x) => x.trim()).filter(Boolean) : metaConfig.scopes).join(','));
  return u.toString();
}

export async function exchangeCode(code: string, redirectUri: string) {
  const short = await call<{ access_token: string }>('GET', '/oauth/access_token', {
    client_id: metaConfig.appId,
    client_secret: metaConfig.appSecret,
    redirect_uri: redirectUri,
    code,
  });
  const long = await call<{ access_token: string; expires_in?: number }>('GET', '/oauth/access_token', {
    grant_type: 'fb_exchange_token',
    client_id: metaConfig.appId,
    client_secret: metaConfig.appSecret,
    fb_exchange_token: short.access_token,
  });
  return { userToken: long.access_token, expiresAt: long.expires_in ? new Date(Date.now() + long.expires_in * 1000).toISOString() : null };
}

export type PageWithIg = { pageId: string; pageName: string; pageToken: string; ig: { id: string; username: string; name?: string; profile_picture_url?: string; followers_count?: number; media_count?: number } | null };

const PAGE_FIELDS = 'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}';

export async function listPagesWithInstagram(userToken: string): Promise<PageWithIg[]> {
  const r = await call<any>('GET', '/me/accounts', { fields: PAGE_FIELDS, limit: 100 }, userToken);
  const pages: PageWithIg[] = (r.data ?? []).map((p: any) => ({ pageId: p.id, pageName: p.name, pageToken: p.access_token, ig: p.instagram_business_account ?? null }));
  if (pages.some((p) => p.ig)) return pages;
  // İşletme İçin Facebook Girişi: Sayfa bir işletme portföyüne aitse /me/accounts boş dönebilir.
  // Kullanıcının onay ekranında seçtiği Sayfalar debug_token -> granular_scopes.target_ids içinde gelir.
  const seen = new Set(pages.map((p) => p.pageId));
  for (const id of await grantedPageIds(userToken)) {
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      const p = await call<any>('GET', `/${id}`, { fields: PAGE_FIELDS }, userToken);
      if (p?.access_token) pages.push({ pageId: p.id, pageName: p.name, pageToken: p.access_token, ig: p.instagram_business_account ?? null });
    } catch {
      /* erişilemeyen Sayfa atlanır */
    }
  }
  return pages;
}

async function grantedPageIds(userToken: string): Promise<string[]> {
  try {
    const d = await call<any>('GET', '/debug_token', { input_token: userToken, access_token: `${metaConfig.appId}|${metaConfig.appSecret}` });
    const ids = new Set<string>();
    for (const g of d?.data?.granular_scopes ?? [])
      if (['pages_show_list', 'pages_read_engagement', 'pages_manage_metadata', 'pages_manage_posts'].includes(g.scope)) for (const t of g.target_ids ?? []) ids.add(String(t));
    return [...ids];
  } catch {
    return [];
  }
}

export async function subscribePage(pageId: string, pageToken: string) {
  return call('POST', `/${pageId}/subscribed_apps`, { subscribed_fields: 'feed' }, pageToken).catch(() => null);
}

// ---------- Kendi hesap ----------
export async function getAccount(igId: string, token: string) {
  return call<any>('GET', `/${igId}`, { fields: 'id,username,name,biography,website,profile_picture_url,followers_count,media_count' }, token);
}

export async function listMedia(igId: string, token: string, max = 100) {
  const out: any[] = [];
  let next: string | null = null;
  let first = true;
  while ((first || next) && out.length < max) {
    const r: any = first
      ? await call('GET', `/${igId}/media`, { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,timestamp,like_count,comments_count', limit: 50 }, token)
      : await call('GET', next!, {}, token);
    first = false;
    out.push(...(r.data ?? []));
    next = r.paging?.next ?? null;
  }
  return out.slice(0, max);
}

export const REELS_METRICS = ['views', 'reach', 'saved', 'shares', 'comments', 'likes', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'reels_skip_rate'];

/** Toplu sorgu hata verirse metrikleri tek tek dener; desteklenmeyenleri atlar. */
export async function mediaInsights(mediaId: string, token: string, metrics = REELS_METRICS) {
  const parse = (r: any) => {
    const o: Record<string, number> = {};
    for (const m of r.data ?? []) o[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? null;
    return o;
  };
  try {
    return { values: parse(await call('GET', `/${mediaId}/insights`, { metric: metrics.join(',') }, token)), skipped: [] as string[] };
  } catch (e: any) {
    if (e instanceof GraphError && (e.isAuth || e.isRateLimit)) throw e;
    const values: Record<string, number> = {};
    const skipped: string[] = [];
    for (const m of metrics) {
      try {
        Object.assign(values, parse(await call('GET', `/${mediaId}/insights`, { metric: m }, token)));
      } catch (err: any) {
        if (err instanceof GraphError && (err.isAuth || err.isRateLimit)) throw err;
        skipped.push(m);
      }
    }
    return { values, skipped };
  }
}

// ---------- Rakip (Business Discovery) ----------
export async function businessDiscovery(igId: string, token: string, username: string, mediaLimit = 30) {
  const u = username.replace(/^@/, '').trim();
  const r = await call<any>('GET', `/${igId}`, {
    fields: `business_discovery.username(${u}){username,name,biography,followers_count,media_count,media.limit(${mediaLimit}){id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,view_count}}`,
  }, token);
  return r.business_discovery;
}

// ---------- Hashtag ----------
export async function hashtagId(igId: string, token: string, tag: string) {
  const r = await call<any>('GET', '/ig_hashtag_search', { user_id: igId, q: tag.replace(/^#/, '') }, token);
  return r.data?.[0]?.id as string | undefined;
}
export async function hashtagMedia(igId: string, token: string, id: string, kind: 'top' | 'recent') {
  const r = await call<any>('GET', `/${id}/${kind}_media`, { user_id: igId, fields: 'id,caption,media_type,permalink,timestamp,like_count,comments_count', limit: 50 }, token);
  return r.data ?? [];
}

// ---------- Yorum ve DM ----------
/** Bir gönderinin yorumları (en yeni önce). replies alanı, hesabın zaten yanıt verip vermediğini görmek için. */
export async function listComments(mediaId: string, token: string, limit = 50) {
  const r: any = await call('GET', `/${mediaId}/comments`, { fields: 'id,text,timestamp,username,from{id,username},replies{id,from{id}}', limit }, token);
  return (r.data ?? []) as Array<{ id: string; text?: string; timestamp?: string; username?: string; from?: { id: string; username?: string }; replies?: { data?: Array<{ id: string; from?: { id: string } }> } }>;
}
/** Yayımlanan gönderiye hesabın kendi yorumunu ekler (ör. sabit yorum metni). */
export async function commentOnMedia(mediaId: string, token: string, message: string) {
  return call<{ id: string }>('POST', `/${mediaId}/comments`, { message }, token);
}
export async function replyToComment(commentId: string, token: string, message: string) {
  return call<{ id: string }>('POST', `/${commentId}/replies`, { message }, token);
}
export async function sendDirectMessage(pageId: string, token: string, recipientId: string, text: string) {
  return call<{ recipient_id: string; message_id: string }>('POST', `/${pageId}/messages`, { recipient: { id: recipientId }, message: { text }, messaging_type: 'RESPONSE' }, token);
}
/** Yoruma özel yanıt (DM): yorumu yazan kişiye tek mesaj gönderir. Meta kuralı: yorumdan sonraki 7 gün içinde, yorum başına bir kez. */
export async function sendPrivateReply(pageId: string, token: string, commentId: string, text: string) {
  return call<{ recipient_id: string; message_id: string }>('POST', `/${pageId}/messages`, { recipient: { comment_id: commentId }, message: { text } }, token);
}

// ---------- Reels yayınlama ----------
export async function createReelsContainer(igId: string, token: string, videoUrl: string, caption: string, trial = false) {
  // trial: Deneme Reels — önce takipçi olmayanlara gösterilir; iyi giderse Instagram otomatik olarak takipçilere açar
  const p: any = { media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: true };
  if (trial) p.trial_params = JSON.stringify({ graduation_strategy: 'SS_PERFORMANCE' });
  return call<{ id: string }>('POST', `/${igId}/media`, p, token);
}
// ---------- Gönderi (fotoğraf / kaydırmalı) ve hikâye yayınlama ----------
export async function createImageContainer(igId: string, token: string, imageUrl: string, caption: string, carouselItem = false) {
  return call<{ id: string }>('POST', `/${igId}/media`, carouselItem ? { image_url: imageUrl, is_carousel_item: true } : { image_url: imageUrl, caption }, token);
}
export async function createCarouselVideoItem(igId: string, token: string, videoUrl: string) {
  return call<{ id: string }>('POST', `/${igId}/media`, { media_type: 'VIDEO', video_url: videoUrl, is_carousel_item: true }, token);
}
export async function createCarouselContainer(igId: string, token: string, children: string[], caption: string) {
  return call<{ id: string }>('POST', `/${igId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, token);
}
export async function createStoryContainer(igId: string, token: string, url: string, isVideo: boolean) {
  return call<{ id: string }>('POST', `/${igId}/media`, isVideo ? { media_type: 'STORIES', video_url: url } : { media_type: 'STORIES', image_url: url }, token);
}
export async function containerStatus(containerId: string, token: string) {
  return call<{ status_code: 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'EXPIRED' | 'ERROR'; id: string }>('GET', `/${containerId}`, { fields: 'status_code' }, token);
}
export async function publishContainer(igId: string, token: string, containerId: string) {
  return call<{ id: string }>('POST', `/${igId}/media_publish`, { creation_id: containerId }, token);
}
export async function publishingLimit(igId: string, token: string) {
  const r = await call<any>('GET', `/${igId}/content_publishing_limit`, { fields: 'quota_usage,config' }, token);
  return r.data?.[0] ?? null;
}

// ---------- Facebook Sayfası Reels (çapraz paylaşım) ----------
export async function fbReelStart(pageId: string, pageToken: string) {
  return call<{ video_id: string; upload_url: string }>('POST', `/${pageId}/video_reels`, { upload_phase: 'start' }, pageToken);
}
/** Videoyu Meta'nın kendisi imzalı adresimizden çeker (file_url) */
export async function fbReelUploadFromUrl(uploadUrl: string, pageToken: string, fileUrl: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 120000);
  try {
    const res = await fetch(uploadUrl, { method: 'POST', headers: { authorization: `OAuth ${pageToken}`, file_url: fileUrl }, signal: ctl.signal });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data.error || data.success === false) {
      const e = data.error ?? {};
      throw new GraphError(e.message ?? data.debug_info?.message ?? `Facebook video yüklemesi başarısız (${res.status})`, res.status, e.code);
    }
    return data;
  } catch (e: any) {
    if (e instanceof GraphError) throw e;
    throw new GraphError(e?.name === 'AbortError' ? 'Facebook yükleme zaman aşımı' : 'Facebook yükleme sunucusuna ulaşılamadı', 0);
  } finally {
    clearTimeout(t);
  }
}
/** Videoyu doğrudan dosya olarak yükler (Meta'nın adresimizden çekmesi CDN tarafından 429 ile engellenebiliyor) */
export async function fbReelUploadFile(uploadUrl: string, pageToken: string, buf: Buffer) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10 * 60000);
  try {
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: { authorization: `OAuth ${pageToken}`, offset: '0', file_size: String(buf.length), 'content-type': 'application/octet-stream' },
      body: new Uint8Array(buf),
      signal: ctl.signal,
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data.error || data.success === false) {
      const e = data.error ?? {};
      throw new GraphError(e.message ?? data.debug_info?.message ?? `Facebook video yüklemesi başarısız (${res.status})`, res.status, e.code);
    }
    return data;
  } catch (e: any) {
    if (e instanceof GraphError) throw e;
    throw new GraphError(e?.name === 'AbortError' ? 'Facebook yükleme zaman aşımı' : 'Facebook yükleme sunucusuna ulaşılamadı', 0);
  } finally {
    clearTimeout(t);
  }
}
export async function fbReelFinish(pageId: string, pageToken: string, videoId: string, description: string) {
  return call<{ success: boolean }>('POST', `/${pageId}/video_reels`, { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description }, pageToken);
}
