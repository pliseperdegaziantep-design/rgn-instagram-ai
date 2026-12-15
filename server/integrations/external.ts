// Google Analytics 4, Google Ads ve TikTok bağlantıları: OAuth, hesap seçimi, günlük senkron.
// Uç noktalar ortam değişkenleriyle değiştirilebilir (testlerde sahte sunucuya yönlendirilir).
import { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one } from '../db.js';
import { config } from '../config.js';
import { sha256 } from '../auth.js';
import { HttpError, bad, notFound, wsAuth, encrypt, decrypt } from '../http.js';
import { audit } from '../settings.js';
import { enqueue, registerJob, NonRetryableError } from '../jobs.js';
import { metaConfig, metaConfigured, exchangeCode as metaExchange } from '../meta/graph.js';

const env = process.env;
export const ext = {
  google: {
    clientId: () => env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: () => env.GOOGLE_CLIENT_SECRET ?? '',
    authBase: () => env.GOOGLE_AUTH_BASE ?? 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: () => env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
    gaData: () => env.GA_DATA_BASE ?? 'https://analyticsdata.googleapis.com/v1beta',
    gaAdmin: () => env.GA_ADMIN_BASE ?? 'https://analyticsadmin.googleapis.com/v1beta',
    adsBase: () => `${env.GADS_BASE ?? 'https://googleads.googleapis.com'}/${env.GADS_VERSION ?? 'v26'}`,
    devToken: () => env.GOOGLE_ADS_DEVELOPER_TOKEN ?? '',
  },
  tiktok: {
    clientKey: () => env.TIKTOK_CLIENT_KEY ?? '',
    clientSecret: () => env.TIKTOK_CLIENT_SECRET ?? '',
    authBase: () => env.TIKTOK_AUTH_BASE ?? 'https://www.tiktok.com/v2/auth/authorize/',
    apiBase: () => env.TIKTOK_API_BASE ?? 'https://open.tiktokapis.com/v2',
  },
  threads: {
    appId: () => env.THREADS_APP_ID ?? '',
    appSecret: () => env.THREADS_APP_SECRET ?? '',
    authBase: () => env.THREADS_AUTH_BASE ?? 'https://threads.net/oauth/authorize',
    apiBase: () => env.THREADS_API_BASE ?? 'https://graph.threads.net',
  },
  pinterest: {
    appId: () => env.PINTEREST_APP_ID ?? '',
    appSecret: () => env.PINTEREST_APP_SECRET ?? '',
    authBase: () => env.PINTEREST_AUTH_BASE ?? 'https://www.pinterest.com/oauth/',
    apiBase: () => env.PINTEREST_API_BASE ?? 'https://api.pinterest.com/v5',
  },
  x: {
    clientId: () => env.X_CLIENT_ID ?? '',
    clientSecret: () => env.X_CLIENT_SECRET ?? '',
    authBase: () => env.X_AUTH_BASE ?? 'https://x.com/i/oauth2/authorize',
    apiBase: () => env.X_API_BASE ?? 'https://api.x.com',
  },
};
const basic = (id: string, secret: string) => 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');
/** X OAuth 2.0 PKCE: doğrulayıcı state'ten türetilir; ayrıca saklamaya gerek kalmaz */
const pkceVerifier = (state: string) => crypto.createHmac('sha256', env.APP_ENCRYPTION_KEY || 'rgn-pkce').update('x:' + state).digest('base64url');

export type Provider = 'ga4' | 'google_ads' | 'tiktok' | 'meta_ads' | 'youtube' | 'threads' | 'pinterest' | 'x';
const PROVIDERS: Record<Provider, { name: string; scopes: string[]; family: 'google' | 'tiktok' | 'meta' | 'threads' | 'pinterest' | 'x' }> = {
  ga4: { name: 'Google Analytics 4', scopes: ['https://www.googleapis.com/auth/analytics.readonly'], family: 'google' },
  google_ads: { name: 'Google Ads', scopes: ['https://www.googleapis.com/auth/adwords'], family: 'google' },
  // video.publish: doğrudan paylaşım (TikTok uygulama denetimi bitene kadar paylaşımlar yalnızca hesap sahibine görünür)
  tiktok: { name: 'TikTok', scopes: ['user.info.basic', 'video.publish', 'video.upload'], family: 'tiktok' },
  youtube: { name: 'YouTube', scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.force-ssl'], family: 'google' },
  meta_ads: { name: 'Meta Ads', scopes: ['ads_read'], family: 'meta' },
  threads: { name: 'Threads', scopes: ['threads_basic', 'threads_content_publish', 'threads_manage_replies', 'threads_read_replies', 'threads_manage_insights'], family: 'threads' },
  pinterest: { name: 'Pinterest', scopes: ['user_accounts:read', 'boards:read', 'boards:write', 'pins:read', 'pins:write'], family: 'pinterest' },
  x: { name: 'X', scopes: ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'], family: 'x' },
};
export function extConfigured(p: Provider) {
  if (PROVIDERS[p].family === 'meta') return metaConfigured();
  if (PROVIDERS[p].family === 'tiktok') return !!(ext.tiktok.clientKey() && ext.tiktok.clientSecret());
  if (p === 'threads') return !!(ext.threads.appId() && ext.threads.appSecret());
  if (p === 'pinterest') return !!(ext.pinterest.appId() && ext.pinterest.appSecret());
  if (p === 'x') return !!(ext.x.clientId() && ext.x.clientSecret());
  // Eylül 2026'dan beri Google Ads API erişimi Cloud projesine bağlı; developer token isteğe bağlı
  if (p === 'google_ads') return !!(ext.google.clientId() && ext.google.clientSecret());
  return !!(ext.google.clientId() && ext.google.clientSecret());
}
export const EXT_NEEDS: Record<Provider, string> = {
  ga4: 'Sunucuda GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (Google Cloud OAuth istemcisi)',
  google_ads: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET; Cloud projesinde Google Ads API açık ve Explorer erişimi onaylı olmalı',
  tiktok: 'Sunucuda TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET (TikTok geliştirici uygulaması)',
  meta_ads: 'Sunucuda META_APP_ID / META_APP_SECRET ve Meta uygulamasında ads_read izni (yalnızca okuma)',
  threads: 'Sunucuda THREADS_APP_ID / THREADS_APP_SECRET (Meta uygulamasında Threads kullanım durumu)',
  pinterest: 'Sunucuda PINTEREST_APP_ID / PINTEREST_APP_SECRET (Pinterest geliştirici uygulaması; tam erişim Pinterest onayından sonra)',
  x: 'Sunucuda X_CLIENT_ID / X_CLIENT_SECRET (X geliştirici uygulaması, OAuth 2.0; X API kullandıkça ücretlidir)',
  youtube: 'Sunucuda GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ve Google Cloud projesinde YouTube Data API v3 açık (Google denetimi bitene kadar yüklemeler gizli kalır)',
};
const redirectUri = (p: Provider) => `${config.appUrl}/api/oauth/${p}/callback`;

class ExtError extends Error {
  constructor(message: string, public status: number, public auth = false) {
    super(message);
  }
}
async function http(url: string, init: RequestInit & { form?: Record<string, string> } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const headers: Record<string, string> = { ...(init.headers as any) };
    let body = init.body;
    if (init.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(init.form).toString();
    }
    const res = await fetch(url, { ...init, headers, body, signal: ctl.signal });
    const data: any = await res.json().catch(() => ({}));
    // TikTok başarılı yanıtta da error nesnesi döndürür (code: "ok")
    const tkErr = data?.error && typeof data.error === 'object' && data.error.code && data.error.code !== 'ok' ? data.error : null;
    if (!res.ok || tkErr) {
      const msg = data?.error_description ?? data?.error?.message ?? tkErr?.message ?? (typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
      throw new ExtError(String(msg).slice(0, 300), res.status, res.status === 401 || data?.error === 'invalid_grant' || tkErr?.code === 'access_token_invalid' || data?.error?.code === 190);
    }
    return data;
  } catch (e: any) {
    if (e instanceof ExtError) throw e;
    throw new ExtError(e?.name === 'AbortError' ? 'Zaman aşımı' : 'Sunucuya ulaşılamadı', 0);
  } finally {
    clearTimeout(t);
  }
}

// ---------- token saklama ve yenileme ----------
type Tok = { access: string; refresh?: string | null; expires_at?: number | null; user_id?: string };
async function saveTok(connId: string, t: Tok) {
  await q(`UPDATE connections SET token_enc=$2, token_expires_at=$3, updated_at=now() WHERE id=$1`, [connId, encrypt(JSON.stringify(t)), t.expires_at ? new Date(t.expires_at).toISOString() : null]);
}
async function exchange(p: Provider, code: string, state = ''): Promise<Tok> {
  if (p === 'threads') {
    const short = await http(`${ext.threads.apiBase()}/oauth/access_token`, { method: 'POST', form: { client_id: ext.threads.appId(), client_secret: ext.threads.appSecret(), grant_type: 'authorization_code', redirect_uri: redirectUri(p), code } });
    const long = await http(`${ext.threads.apiBase()}/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(ext.threads.appSecret())}&access_token=${encodeURIComponent(short.access_token)}`);
    return { access: long.access_token, refresh: null, expires_at: Date.now() + (long.expires_in ?? 60 * 86400) * 1000, user_id: String(short.user_id ?? '') } as Tok;
  }
  if (p === 'pinterest') {
    const r = await http(`${ext.pinterest.apiBase()}/oauth/token`, { method: 'POST', headers: { authorization: basic(ext.pinterest.appId(), ext.pinterest.appSecret()) }, form: { grant_type: 'authorization_code', code, redirect_uri: redirectUri(p) } });
    return { access: r.access_token, refresh: r.refresh_token ?? null, expires_at: Date.now() + (r.expires_in ?? 30 * 86400) * 1000 };
  }
  if (p === 'x') {
    const r = await http(`${ext.x.apiBase()}/2/oauth2/token`, { method: 'POST', headers: { authorization: basic(ext.x.clientId(), ext.x.clientSecret()) }, form: { grant_type: 'authorization_code', code, redirect_uri: redirectUri(p), code_verifier: pkceVerifier(state), client_id: ext.x.clientId() } });
    return { access: r.access_token, refresh: r.refresh_token ?? null, expires_at: Date.now() + (r.expires_in ?? 7200) * 1000 };
  }
  if (PROVIDERS[p].family === 'meta') {
    try {
      const r = await metaExchange(code, redirectUri(p));
      return { access: r.userToken, refresh: null, expires_at: r.expiresAt ? new Date(r.expiresAt).getTime() : Date.now() + 60 * 86400000 };
    } catch (e: any) {
      throw new ExtError(String(e?.message ?? e).slice(0, 300), e?.status ?? 0, !!e?.isAuth);
    }
  }
  if (PROVIDERS[p].family === 'google') {
    const r = await http(ext.google.tokenUrl(), { method: 'POST', form: { code, client_id: ext.google.clientId(), client_secret: ext.google.clientSecret(), redirect_uri: redirectUri(p), grant_type: 'authorization_code' } });
    return { access: r.access_token, refresh: r.refresh_token ?? null, expires_at: Date.now() + (r.expires_in ?? 3600) * 1000 };
  }
  const r = await http(`${ext.tiktok.apiBase()}/oauth/token/`, { method: 'POST', form: { client_key: ext.tiktok.clientKey(), client_secret: ext.tiktok.clientSecret(), code, grant_type: 'authorization_code', redirect_uri: redirectUri(p) } });
  return { access: r.access_token, refresh: r.refresh_token ?? null, expires_at: Date.now() + (r.expires_in ?? 86400) * 1000 };
}
export async function accessToken(conn: any): Promise<string> {
  const t: Tok = JSON.parse(decrypt(conn.token_enc));
  if (conn.provider === 'threads') {
    // Threads uzun ömürlü anahtarı (60 gün) süresi dolmadan yenilenir; son 7 güne girince yenile
    if (!t.expires_at || t.expires_at - 7 * 86400000 > Date.now()) return t.access;
    if (t.expires_at < Date.now()) throw new ExtError('Threads bağlantısının süresi doldu; yeniden bağlanın.', 401, true);
    const r = await http(`${ext.threads.apiBase()}/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(t.access)}`);
    const nt: Tok = { ...t, access: r.access_token, expires_at: Date.now() + (r.expires_in ?? 60 * 86400) * 1000 };
    await saveTok(conn.id, nt);
    return nt.access;
  }
  if (!t.expires_at || t.expires_at - 120000 > Date.now()) return t.access;
  if (!t.refresh) throw new ExtError('Bağlantının süresi doldu; yeniden bağlanın.', 401, true);
  const p = conn.provider as Provider;
  let nt: Tok;
  if (PROVIDERS[p].family === 'google') {
    const r = await http(ext.google.tokenUrl(), { method: 'POST', form: { client_id: ext.google.clientId(), client_secret: ext.google.clientSecret(), refresh_token: t.refresh, grant_type: 'refresh_token' } });
    nt = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires_at: Date.now() + (r.expires_in ?? 3600) * 1000 };
  } else if (p === 'pinterest') {
    const r = await http(`${ext.pinterest.apiBase()}/oauth/token`, { method: 'POST', headers: { authorization: basic(ext.pinterest.appId(), ext.pinterest.appSecret()) }, form: { grant_type: 'refresh_token', refresh_token: t.refresh } });
    nt = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires_at: Date.now() + (r.expires_in ?? 30 * 86400) * 1000 };
  } else if (p === 'x') {
    const r = await http(`${ext.x.apiBase()}/2/oauth2/token`, { method: 'POST', headers: { authorization: basic(ext.x.clientId(), ext.x.clientSecret()) }, form: { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: ext.x.clientId() } });
    nt = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires_at: Date.now() + (r.expires_in ?? 7200) * 1000 };
  } else {
    const r = await http(`${ext.tiktok.apiBase()}/oauth/token/`, { method: 'POST', form: { client_key: ext.tiktok.clientKey(), client_secret: ext.tiktok.clientSecret(), refresh_token: t.refresh, grant_type: 'refresh_token' } });
    nt = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires_at: Date.now() + (r.expires_in ?? 86400) * 1000 };
  }
  await saveTok(conn.id, nt);
  return nt.access;
}
async function markError(conn: any, e: any) {
  if (e instanceof ExtError && e.auth) {
    await q(`UPDATE connections SET status='expired', last_error=$2 WHERE id=$1`, [conn.id, 'Bağlantının süresi doldu veya izin geri alındı. Yeniden bağlayın.']);
    // Kopan bağlantı sessiz kalmasın: bir kez bildir
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'connection_broken',$2,$3,'/entegrasyonlar',$4) ON CONFLICT (workspace_id,dedupe_key) DO NOTHING`, [
      conn.workspace_id, `Bağlantı koptu: ${conn.provider}`, 'Bu bağlantı yenilenene kadar ilgili paylaşım ve veri akışı çalışmaz. Entegrasyonlar sayfasından yeniden bağlayın.', `connbroken:${conn.id}:${new Date().toISOString().slice(0, 10)}`,
    ]).catch(() => {});
    throw new NonRetryableError('auth');
  }
  await q(`UPDATE connections SET last_error=$2 WHERE id=$1`, [conn.id, String(e?.message ?? e).slice(0, 300)]);
  throw e;
}

const metaGet = (path: string, tok: string, params: Record<string, string> = {}) => {
  const u = new URL(path.startsWith('http') ? path : `${metaConfig.graphBase}/${metaConfig.version}${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return http(u.toString(), { headers: { authorization: `Bearer ${tok}` } });
};
// Meta reklam "aksiyon" türlerinden potansiyel müşteri ve mesaj sayıları
const LEAD_ACTIONS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];
const MSG_ACTIONS = ['onsite_conversion.messaging_conversation_started_7d'];
const sumActions = (actions: any[] | undefined, types: string[]) => {
  const vals = (actions ?? []).filter((a) => types.includes(a.action_type)).map((a) => Number(a.value ?? 0));
  return vals.length ? Math.max(...vals) : 0; // aynı olay birden çok türde sayılabilir; çift saymamak için en büyüğü
};

// ---------- hesap/mülk seçenekleri ----------
async function loadChoices(conn: any) {
  const tok = await accessToken(conn);
  const p = conn.provider as Provider;
  if (p === 'ga4') {
    const r = await http(`${ext.google.gaAdmin()}/accountSummaries?pageSize=200`, { headers: { authorization: `Bearer ${tok}` } });
    return (r.accountSummaries ?? []).flatMap((a: any) => (a.propertySummaries ?? []).map((ps: any) => ({ id: String(ps.property).replace('properties/', ''), name: `${ps.displayName} (${a.displayName})` })));
  }
  if (p === 'meta_ads') {
    const out: any[] = [];
    let next: string | undefined = undefined;
    let r: any = await metaGet('/me/adaccounts', tok, { fields: 'account_id,name,currency,account_status', limit: '100' });
    for (let i = 0; i < 5; i++) {
      for (const a of r.data ?? []) out.push({ id: String(a.account_id), name: `${a.name ?? 'Reklam hesabı'} (${a.account_id}, ${a.currency ?? ''})` });
      next = r.paging?.next;
      if (!next) break;
      r = await metaGet(next, tok);
    }
    return out;
  }
  if (p === 'pinterest') {
    const out: any[] = [];
    let bookmark = '';
    for (let i = 0; i < 5; i++) {
      const r = await http(`${ext.pinterest.apiBase()}/boards?page_size=100${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`, { headers: { authorization: `Bearer ${tok}` } });
      for (const b of r.items ?? []) out.push({ id: String(b.id), name: b.name });
      bookmark = r.bookmark;
      if (!bookmark) break;
    }
    return out;
  }
  if (p === 'google_ads') {
    const r = await http(`${ext.google.adsBase()}/customers:listAccessibleCustomers`, { headers: { authorization: `Bearer ${tok}`, ...(ext.google.devToken() ? { 'developer-token': ext.google.devToken() } : {}) } });
    return (r.resourceNames ?? []).map((n: string) => ({ id: n.replace('customers/', ''), name: `Google Ads ${n.replace('customers/', '').replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}` }));
  }
  return [];
}

// ---------- senkron ----------
const day = (d: Date) => d.toISOString().slice(0, 10);
export async function syncExt(connId: string) {
  const conn = await one<any>(`SELECT * FROM connections WHERE id=$1`, [connId]);
  if (!conn || conn.status !== 'connected') return;
  try {
    const tok = await accessToken(conn);
    const p = conn.provider as Provider;
    if (p === 'ga4') {
      const prop = conn.config?.property_id;
      if (!prop) return;
      const r = await http(`${ext.google.gaData()}/properties/${prop}:runReport`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
        body: JSON.stringify({ dateRanges: [{ startDate: '28daysAgo', endDate: 'yesterday' }], dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'keyEvents' }, { name: 'engagedSessions' }], limit: 5000 }),
      });
      for (const row of r.rows ?? []) {
        const [d, ch] = row.dimensionValues.map((v: any) => v.value);
        const [s, u, k, e] = row.metricValues.map((v: any) => Number(v.value));
        await q(
          `INSERT INTO ga4_daily(workspace_id,connection_id,date,channel,sessions,active_users,key_events,engaged_sessions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (connection_id,date,channel) DO UPDATE SET sessions=EXCLUDED.sessions, active_users=EXCLUDED.active_users, key_events=EXCLUDED.key_events, engaged_sessions=EXCLUDED.engaged_sessions`,
          [conn.workspace_id, conn.id, `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, ch || '(yok)', s, u, k, e],
        );
      }
    }
    if (p === 'google_ads') {
      const cid = conn.config?.customer_id;
      if (!cid) return;
      const headers: Record<string, string> = { authorization: `Bearer ${tok}`, 'content-type': 'application/json' };
      if (ext.google.devToken()) headers['developer-token'] = ext.google.devToken();
      if (conn.config?.login_customer_id) headers['login-customer-id'] = conn.config.login_customer_id;
      const query = `SELECT campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, customer.currency_code FROM campaign WHERE segments.date DURING LAST_30_DAYS`;
      const r = await http(`${ext.google.adsBase()}/customers/${cid}/googleAds:search`, { method: 'POST', headers, body: JSON.stringify({ query }) });
      for (const row of r.results ?? []) {
        await q(
          `INSERT INTO ad_metrics(workspace_id,source,platform,date,campaign,spend,impressions,clicks,platform_conversions,currency) VALUES ($1,'google_ads_api','google',$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (workspace_id,source,platform,date,campaign) DO UPDATE SET spend=EXCLUDED.spend, impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, platform_conversions=EXCLUDED.platform_conversions, imported_at=now()`,
          [conn.workspace_id, row.segments?.date, row.campaign?.name ?? '(adsız)', Number(row.metrics?.costMicros ?? 0) / 1e6, Number(row.metrics?.impressions ?? 0), Number(row.metrics?.clicks ?? 0), Math.round(Number(row.metrics?.conversions ?? 0)), row.customer?.currencyCode ?? 'TRY'],
        );
      }
    }
    if (p === 'meta_ads') {
      const acc = conn.config?.ad_account_id;
      if (!acc) return;
      let r: any = await metaGet(`/act_${acc}/insights`, tok, {
        level: 'campaign', time_increment: '1', date_preset: 'last_30d', limit: '500',
        fields: 'campaign_name,spend,impressions,clicks,actions,account_currency,date_start',
      });
      for (let page = 0; page < 20; page++) {
        for (const row of r.data ?? []) {
          await q(
            `INSERT INTO ad_metrics(workspace_id,source,platform,date,campaign,spend,impressions,clicks,leads,platform_conversions,currency) VALUES ($1,'meta_api','meta',$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (workspace_id,source,platform,date,campaign) DO UPDATE SET spend=EXCLUDED.spend, impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, leads=EXCLUDED.leads, platform_conversions=EXCLUDED.platform_conversions, imported_at=now()`,
            [conn.workspace_id, row.date_start, row.campaign_name ?? '(adsız)', Number(row.spend ?? 0), Number(row.impressions ?? 0), Number(row.clicks ?? 0), sumActions(row.actions, LEAD_ACTIONS), sumActions(row.actions, MSG_ACTIONS), row.account_currency ?? 'TRY'],
          );
        }
        if (!r.paging?.next) break;
        r = await metaGet(r.paging.next, tok);
      }
    }
    if (p === 'youtube') {
      const r = await http(`${env.YT_API_BASE ?? 'https://www.googleapis.com/youtube/v3'}/channels?part=snippet,statistics&mine=true`, { headers: { authorization: `Bearer ${tok}` } });
      const ch = r.items?.[0];
      if (!ch) throw new ExtError('Bu Google hesabında YouTube kanalı yok. Önce YouTube kanalı oluşturun.', 400);
      await q(`UPDATE connections SET display_name=$2, external_account_id=$3, config=config || $4 WHERE id=$1`, [conn.id, `YouTube: ${ch.snippet?.title ?? ch.id}`, `youtube:${ch.id}`, JSON.stringify({ channel_id: ch.id })]);
      await q(
        `INSERT INTO channel_snapshots(workspace_id,connection_id,day,followers,likes,videos) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (connection_id,day) DO UPDATE SET followers=EXCLUDED.followers, videos=EXCLUDED.videos`,
        [conn.workspace_id, conn.id, day(new Date()), Number(ch.statistics?.subscriberCount ?? 0) || null, null, Number(ch.statistics?.videoCount ?? 0) || null],
      );
    }
    if (p === 'tiktok') {
      const sc: string[] = Array.isArray(conn.scopes) ? conn.scopes : [];
      const stats = sc.includes('user.info.stats');
      const ui = await http(`${ext.tiktok.apiBase()}/user/info/?fields=open_id,display_name,avatar_url${stats ? ',follower_count,likes_count,video_count' : ''}`, { headers: { authorization: `Bearer ${tok}` } });
      const u = ui.data?.user ?? {};
      await q(`UPDATE connections SET display_name=$2, config=config || $3 WHERE id=$1`, [conn.id, u.display_name ? `TikTok: ${u.display_name}` : conn.display_name, JSON.stringify({ profile: { display_name: u.display_name, avatar_url: u.avatar_url } })]);
      if (stats) await q(
        `INSERT INTO channel_snapshots(workspace_id,connection_id,day,followers,likes,videos) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (connection_id,day) DO UPDATE SET followers=EXCLUDED.followers, likes=EXCLUDED.likes, videos=EXCLUDED.videos`,
        [conn.workspace_id, conn.id, day(new Date()), u.follower_count ?? null, u.likes_count ?? null, u.video_count ?? null],
      );
      let cursor: number | undefined;
      // video.list izni yoksa (uygulama yalnızca paylaşım izniyle onaylandıysa) video listesi atlanır
      for (let page = 0; page < (sc.includes('video.list') ? 5 : 0); page++) {
        const r = await http(`${ext.tiktok.apiBase()}/video/list/?fields=id,title,video_description,share_url,cover_image_url,duration,create_time,view_count,like_count,comment_count,share_count`, {
          method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }),
        });
        for (const v of r.data?.videos ?? []) {
          await q(
            `INSERT INTO tiktok_videos(workspace_id,connection_id,video_id,title,description,share_url,cover_image_url,duration,created_at,view_count,like_count,comment_count,share_count) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,to_timestamp($9),$10,$11,$12,$13)
             ON CONFLICT (connection_id,video_id) DO UPDATE SET view_count=EXCLUDED.view_count, like_count=EXCLUDED.like_count, comment_count=EXCLUDED.comment_count, share_count=EXCLUDED.share_count, title=EXCLUDED.title, observed_at=now()`,
            [conn.workspace_id, conn.id, String(v.id), v.title ?? null, v.video_description ?? null, v.share_url ?? null, v.cover_image_url ?? null, v.duration ?? null, v.create_time ?? 0, v.view_count ?? null, v.like_count ?? null, v.comment_count ?? null, v.share_count ?? null],
          );
        }
        if (!r.data?.has_more) break;
        cursor = r.data.cursor;
      }
    }
    if (p === 'threads') {
      const me = await http(`${ext.threads.apiBase()}/v1.0/me?fields=id,username&access_token=${encodeURIComponent(tok)}`);
      await q(`UPDATE connections SET display_name=$2, external_account_id=$3, config=config || $4 WHERE id=$1`, [conn.id, `Threads: @${me.username ?? me.id}`, `threads:${me.id}`, JSON.stringify({ user_id: String(me.id), username: me.username })]);
    }
    if (p === 'pinterest') {
      const me = await http(`${ext.pinterest.apiBase()}/user_account`, { headers: { authorization: `Bearer ${tok}` } });
      await q(`UPDATE connections SET display_name=$2, config=config || $3 WHERE id=$1`, [conn.id, `Pinterest: ${me.username ?? ''}${conn.config?.board_id ? ' · ' + ((conn.config.choices ?? []).find((b: any) => b.id === conn.config.board_id)?.name ?? '') : ''}`, JSON.stringify({ username: me.username })]);
    }
    if (p === 'x') {
      const me = await http(`${ext.x.apiBase()}/2/users/me`, { headers: { authorization: `Bearer ${tok}` } });
      await q(`UPDATE connections SET display_name=$2, external_account_id=$3, config=config || $4 WHERE id=$1`, [conn.id, `X: @${me.data?.username ?? ''}`, `x:${me.data?.id}`, JSON.stringify({ user_id: me.data?.id, username: me.data?.username })]);
    }
    await q(`UPDATE connections SET last_sync_at=now(), last_error=NULL WHERE id=$1`, [conn.id]);
  } catch (e) {
    await markError(conn, e);
  }
}
registerJob('ext_sync', async (p) => {
  await syncExt(p.connectionId);
});
registerJob('ext_daily', async () => {
  const d = day(new Date());
  for (const c of await q<any>(`SELECT id, workspace_id FROM connections WHERE provider IN ('ga4','google_ads','tiktok','meta_ads','youtube','threads','pinterest','x') AND status='connected'`))
    await enqueue('ext_sync', { connectionId: c.id }, { workspaceId: c.workspace_id, key: `ext:${c.id}:${d}` });
});

/** YZ bağlamı için kanal özeti (yalnızca gerçek veriler) */
export async function channelContext(ws: string) {
  const lines: string[] = [];
  const ga = await q<any>(`SELECT channel, sum(sessions)::int s, sum(key_events)::numeric k FROM ga4_daily WHERE workspace_id=$1 AND date >= current_date - 28 GROUP BY channel ORDER BY s DESC LIMIT 8`, [ws]);
  if (ga.length) lines.push('WEB SİTESİ TRAFİĞİ (GA4, son 28 gün): ' + ga.map((r) => `${r.channel} ${r.s} oturum/${Number(r.k)} anahtar etkinlik`).join('; '));
  const tt = await q<any>(`SELECT title, description, view_count, like_count, share_count FROM tiktok_videos WHERE workspace_id=$1 ORDER BY view_count DESC NULLS LAST LIMIT 5`, [ws]);
  for (const v of tt) lines.push(`TİKTOK ÖNE ÇIKAN (${v.view_count} izlenme, ${v.share_count} paylaşım): "${String(v.title || v.description || '').slice(0, 160)}"`);
  const ads = await q<any>(`SELECT campaign, sum(spend)::numeric sp, sum(clicks)::int c, sum(platform_conversions)::int cv, max(currency) cur FROM ad_metrics WHERE workspace_id=$1 AND platform='google' AND date >= current_date - 30 GROUP BY campaign ORDER BY sp DESC LIMIT 5`, [ws]);
  for (const a of ads) lines.push(`GOOGLE ADS (30 gün) ${a.campaign}: harcama ${Number(a.sp).toFixed(2)} ${a.cur}, ${a.c} tıklama, ${a.cv} dönüşüm`);
  const meta = await q<any>(`SELECT campaign, sum(spend)::numeric sp, sum(clicks)::int c, sum(leads)::int l, sum(platform_conversions)::int m, max(currency) cur FROM ad_metrics WHERE workspace_id=$1 AND source='meta_api' AND date >= current_date - 30 GROUP BY campaign ORDER BY sp DESC LIMIT 5`, [ws]);
  for (const a of meta) lines.push(`META ADS (30 gün) ${a.campaign}: harcama ${Number(a.sp).toFixed(2)} ${a.cur}, ${a.c} tıklama, ${a.m} mesaj başlatma, ${a.l} form/lead`);
  return lines.join('\n');
}

// ---------- uç noktalar ----------
export async function registerExternal(app: FastifyInstance) {
  const provEnum = z.enum(['ga4', 'google_ads', 'tiktok', 'meta_ads', 'youtube', 'threads', 'pinterest', 'x']);

  app.post('/api/ws/oauth/:provider/start', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const p = provEnum.parse((req.params as any).provider);
    if (!extConfigured(p)) throw new HttpError(409, `${PROVIDERS[p].name} uygulama bilgileri sunucuda tanımlı değil: ${EXT_NEEDS[p]}`, 'NOT_CONFIGURED');
    const state = crypto.randomBytes(24).toString('base64url');
    await q(`INSERT INTO oauth_states(id,workspace_id,user_id,provider,expires_at) VALUES ($1,$2,$3,$4, now() + interval '15 minutes')`, [sha256(state), ctx.workspaceId, ctx.userId, p]);
    let url: URL;
    if (PROVIDERS[p].family === 'google') {
      url = new URL(ext.google.authBase());
      url.search = new URLSearchParams({ client_id: ext.google.clientId(), redirect_uri: redirectUri(p), response_type: 'code', scope: PROVIDERS[p].scopes.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state }).toString();
    } else if (PROVIDERS[p].family === 'meta') {
      url = new URL(`${metaConfig.oauthBase}/${metaConfig.version}/dialog/oauth`);
      url.search = new URLSearchParams({ client_id: metaConfig.appId, redirect_uri: redirectUri(p), response_type: 'code', scope: PROVIDERS[p].scopes.join(','), state }).toString();
    } else if (p === 'threads') {
      url = new URL(ext.threads.authBase());
      url.search = new URLSearchParams({ client_id: ext.threads.appId(), redirect_uri: redirectUri(p), response_type: 'code', scope: PROVIDERS[p].scopes.join(','), state }).toString();
    } else if (p === 'pinterest') {
      url = new URL(ext.pinterest.authBase());
      url.search = new URLSearchParams({ client_id: ext.pinterest.appId(), redirect_uri: redirectUri(p), response_type: 'code', scope: PROVIDERS[p].scopes.join(','), state }).toString();
    } else if (p === 'x') {
      url = new URL(ext.x.authBase());
      const challenge = crypto.createHash('sha256').update(pkceVerifier(state)).digest('base64url');
      url.search = new URLSearchParams({ response_type: 'code', client_id: ext.x.clientId(), redirect_uri: redirectUri(p), scope: PROVIDERS[p].scopes.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
    } else {
      url = new URL(ext.tiktok.authBase());
      url.search = new URLSearchParams({ client_key: ext.tiktok.clientKey(), redirect_uri: redirectUri(p), response_type: 'code', scope: PROVIDERS[p].scopes.join(','), state }).toString();
    }
    return { url: url.toString() };
  });

  app.get('/api/oauth/:provider/callback', async (req, reply) => {
    const p = provEnum.safeParse((req.params as any).provider);
    const qs = req.query as any;
    const back = (msg: string, ok = false) => reply.redirect(`/app/#/entegrasyonlar?${ok ? 'baglandi' : 'hata'}=${encodeURIComponent(msg)}`);
    if (!p.success) return back('Bilinmeyen sağlayıcı.');
    if (qs.error) return back(String(qs.error_description ?? qs.error).slice(0, 200));
    const st = typeof qs.state === 'string' ? await one<any>(`DELETE FROM oauth_states WHERE id=$1 AND provider=$2 AND expires_at > now() RETURNING *`, [sha256(qs.state), p.data]) : null;
    if (!st || typeof qs.code !== 'string') return back('Bağlantı isteği geçersiz veya süresi dolmuş. Tekrar deneyin.');
    const m = await one<any>(`SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2`, [st.workspace_id, st.user_id]);
    if (!m || !['owner', 'admin'].includes(m.role)) return back('Bu bağlantı için yetkiniz yok.');
    let tok: Tok;
    try {
      tok = await exchange(p.data, qs.code, qs.state);
    } catch (e: any) {
      return back(`${PROVIDERS[p.data].name} hatası: ${e.message}`);
    }
    const conn =
      (await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider=$2 LIMIT 1`, [st.workspace_id, p.data])) ??
      (await one<any>(`INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id) VALUES ($1,$2,'pending_setup',$3,$4) RETURNING *`, [st.workspace_id, p.data, PROVIDERS[p.data].name, `${p.data}:${st.workspace_id}`]));
    await saveTok(conn.id, tok);
    await q(`UPDATE connections SET scopes=$2, last_error=NULL WHERE id=$1`, [conn.id, PROVIDERS[p.data].scopes]);
    const fresh = await one<any>(`SELECT * FROM connections WHERE id=$1`, [conn.id]);
    if (p.data === 'tiktok' || p.data === 'youtube' || p.data === 'threads' || p.data === 'x') {
      await q(`UPDATE connections SET status='connected' WHERE id=$1`, [conn.id]);
    } else {
      let choices: any[] = [];
      try {
        choices = await loadChoices(fresh);
      } catch (e: any) {
        await q(`UPDATE connections SET status='pending_setup', last_error=$2 WHERE id=$1`, [conn.id, String(e.message).slice(0, 300)]);
        return back(`Bağlandı ama hesap listesi alınamadı: ${e.message}`);
      }
      const key = p.data === 'ga4' ? 'property_id' : p.data === 'meta_ads' ? 'ad_account_id' : p.data === 'pinterest' ? 'board_id' : 'customer_id';
      if (choices.length === 1) await q(`UPDATE connections SET status='connected', config=config || $2, display_name=$3 WHERE id=$1`, [conn.id, JSON.stringify({ [key]: choices[0].id, choices }), choices[0].name]);
      else await q(`UPDATE connections SET status='pending_setup', config=config || $2 WHERE id=$1`, [conn.id, JSON.stringify({ choices })]);
    }
    await enqueue('ext_sync', { connectionId: conn.id }, { workspaceId: st.workspace_id, key: `ext:${conn.id}:${Date.now()}` });
    await audit({ workspaceId: st.workspace_id, userId: st.user_id, action: `${p.data}.connect` });
    return back(PROVIDERS[p.data].name, true);
  });

  app.get('/api/ws/oauth/:provider/choices', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const p = provEnum.parse((req.params as any).provider);
    const c = await one<any>(`SELECT config FROM connections WHERE workspace_id=$1 AND provider=$2`, [ctx.workspaceId, p]);
    if (!c) throw notFound();
    return c.config?.choices ?? [];
  });

  app.post('/api/ws/oauth/:provider/select', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const p = provEnum.parse((req.params as any).provider);
    const { id, login_customer_id } = z.object({ id: z.string().regex(/^\d{3,20}$/, 'Geçersiz kimlik'), login_customer_id: z.string().regex(/^\d{10}$/).optional() }).parse(req.body);
    const c = await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider=$2`, [ctx.workspaceId, p]);
    if (!c) throw notFound();
    const choice = (c.config?.choices ?? []).find((x: any) => x.id === id);
    if (!choice) throw bad('Bu hesap bu bağlantının erişebildiği hesaplar arasında değil.');
    const key = p === 'ga4' ? 'property_id' : p === 'meta_ads' ? 'ad_account_id' : p === 'pinterest' ? 'board_id' : 'customer_id';
    await q(`UPDATE connections SET status='connected', config=config || $2, display_name=$3 WHERE id=$1`, [c.id, JSON.stringify({ [key]: id, ...(login_customer_id ? { login_customer_id } : {}) }), choice.name]);
    await enqueue('ext_sync', { connectionId: c.id }, { workspaceId: ctx.workspaceId, key: `ext:${c.id}:${Date.now()}` });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: `${p}.select`, meta: { id } });
    return { ok: true };
  });

  app.post('/api/ws/oauth/:provider/sync', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const p = provEnum.parse((req.params as any).provider);
    const c = await one<any>(`SELECT id FROM connections WHERE workspace_id=$1 AND provider=$2 AND status='connected'`, [ctx.workspaceId, p]);
    if (!c) throw bad('Bağlı hesap yok.');
    await enqueue('ext_sync', { connectionId: c.id }, { workspaceId: ctx.workspaceId, key: `ext:${c.id}:${Date.now()}` });
    return { ok: true };
  });

  app.get('/api/ws/channels', async (req) => {
    const ctx = await wsAuth(req, 'reports.read');
    const ga = await q(`SELECT channel, sum(sessions)::int sessions, sum(active_users)::int users, sum(key_events)::numeric key_events FROM ga4_daily WHERE workspace_id=$1 AND date >= current_date - 28 GROUP BY channel ORDER BY sessions DESC`, [ctx.workspaceId]);
    const gaDaily = await q(`SELECT date, sum(sessions)::int sessions FROM ga4_daily WHERE workspace_id=$1 AND date >= current_date - 28 GROUP BY date ORDER BY date`, [ctx.workspaceId]);
    const tiktok = await q(`SELECT video_id, title, description, share_url, view_count, like_count, comment_count, share_count, created_at FROM tiktok_videos WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 50`, [ctx.workspaceId]);
    const tkSnap = await q(`SELECT day, followers, likes, videos FROM channel_snapshots s JOIN connections c ON c.id=s.connection_id WHERE s.workspace_id=$1 AND c.provider='tiktok' ORDER BY day`, [ctx.workspaceId]);
    const ads = await q(`SELECT campaign, sum(spend)::numeric spend, sum(impressions)::bigint impressions, sum(clicks)::bigint clicks, sum(platform_conversions)::int conversions, max(currency) currency FROM ad_metrics WHERE workspace_id=$1 AND source='google_ads_api' AND date >= current_date - 30 GROUP BY campaign ORDER BY spend DESC`, [ctx.workspaceId]);
    const metaAds = await q(`SELECT campaign, sum(spend)::numeric spend, sum(impressions)::bigint impressions, sum(clicks)::bigint clicks, sum(leads)::int leads, sum(platform_conversions)::int messages, max(currency) currency FROM ad_metrics WHERE workspace_id=$1 AND source='meta_api' AND date >= current_date - 30 GROUP BY campaign ORDER BY spend DESC`, [ctx.workspaceId]);
    return { ga4: { channels: ga, daily: gaDaily }, tiktok: { videos: tiktok, snapshots: tkSnap }, google_ads: { campaigns: ads }, meta_ads: { campaigns: metaAds } };
  });
}
