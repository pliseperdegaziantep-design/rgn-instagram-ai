// Karne: (1) Açılış puanı — her Reels'in "geçme oranı"na göre yeşil/sarı/kırmızı notu ve 24 saat uyarısı
//        (2) Sistem sağlığı — bağlantılar, başarısız işler, YZ bütçesi, bekleyen onaylar: gerçekte ne çalışıyor, ne çalışmıyor
import type { FastifyInstance } from 'fastify';
import { q, one } from './db.js';
import { wsAuth } from './http.js';
import { enqueue, registerJob } from './jobs.js';
import { dataStart } from './datastart.js';

export const GREEN_MAX = 50; // geçme oranı < %50 → yeşil (Ferhat'ın tutan videoları %42–50)
export const RED_MIN = 60; //  geçme oranı > %60 → kırmızı (tutmayanlar %65–77)
export type Grade = 'yesil' | 'sari' | 'kirmizi' | 'veri_yok';
// Meta reels_skip_rate değeri yüzde olarak verir (0–100); büyüklüğe bakıp dönüştürme yapılmaz
const pct = (v: any) => (v == null ? null : +Number(v).toFixed(1));
export function gradeOf(skip: any, views?: any): Grade {
  if (views !== undefined && !(Number(views) >= 100)) return 'veri_yok'; // 100 izlenmenin altında (silinmiş/arşivlenmiş video) oran anlamsız
  const s = pct(skip);
  if (s == null) return 'veri_yok';
  return s < GREEN_MAX ? 'yesil' : s > RED_MIN ? 'kirmizi' : 'sari';
}

export async function hookScores(ws: string) {
  const start = await dataStart(ws);
  const rows = await q<any>(
    `SELECT m.id, m.caption, m.permalink, m.thumbnail_url, m.posted_at, m.views, m.reach, m.shares, m.saved, m.avg_watch_time_ms, m.skip_rate, m.ai_tags
       FROM ig_media m WHERE m.workspace_id=$1 AND (m.media_product_type='REELS' OR m.media_type='VIDEO') AND m.posted_at > now() - interval '60 days' AND m.posted_at >= coalesce($2::timestamptz, '-infinity')
      ORDER BY m.posted_at DESC LIMIT 60`,
    [ws, start],
  );
  const reels = rows.map((r) => ({
    id: r.id, title: String(r.caption ?? '').split('\n')[0].slice(0, 90) || '(açıklamasız)', permalink: r.permalink, thumbnail_url: r.thumbnail_url, posted_at: r.posted_at,
    views: r.views, skip: pct(r.skip_rate), watch_s: r.avg_watch_time_ms != null ? +(r.avg_watch_time_ms / 1000).toFixed(1) : null,
    shares: r.shares, saved: r.saved, grade: Date.now() - new Date(r.posted_at).getTime() < 24 * 3600e3 ? ('veri_yok' as Grade) : gradeOf(r.skip_rate, r.views), early: Date.now() - new Date(r.posted_at).getTime() < 24 * 3600e3, hook_type: r.ai_tags?.hook_type ?? r.ai_tags?.hook ?? null,
  }));
  const scored = reels.filter((r) => r.grade !== 'veri_yok');
  const count = (g: Grade) => scored.filter((r) => r.grade === g).length;
  const avgViews = (g: Grade) => { const a = scored.filter((r) => r.grade === g && r.views != null); return a.length ? Math.round(a.reduce((s, r) => s + r.views, 0) / a.length) : null; };
  return {
    thresholds: { green_max: GREEN_MAX, red_min: RED_MIN }, since: start,
    summary: { yesil: count('yesil'), sari: count('sari'), kirmizi: count('kirmizi'), avg_views: { yesil: avgViews('yesil'), sari: avgViews('sari'), kirmizi: avgViews('kirmizi') } },
    reels,
  };
}

/** İçerik üretim istemlerine giren ders: hangi açılış tuttu, hangisi tutmadı (gerçek veriden) */
export async function hookLesson(ws: string): Promise<string> {
  const { reels } = await hookScores(ws);
  const sc = reels.filter((r) => r.grade !== 'veri_yok' && (r.views ?? 0) >= 500);
  if (sc.length < 5) return '';
  const best = [...sc].filter((r) => r.grade !== 'kirmizi').sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 4);
  const worst = sc.filter((r) => r.grade === 'kirmizi').slice(0, 5);
  const line = (r: any) => `- ${String(r.posted_at).slice(0, 10)} · geçme %${r.skip} · ${r.views} izlenme · ort. ${r.watch_s ?? '?'} sn · "${r.title}"`;
  // Yalnız hesaplanan değerler yazılır; karşılaştırma için iki grupta da en az 2 örnek gerekir
  const good = sc.filter((r) => r.grade !== 'kirmizi');
  const avg = (a: any[]) => (a.length ? Math.round(a.reduce((t, r) => t + (r.views ?? 0), 0) / a.length) : 0);
  const canCompare = good.length >= 2 && worst.length >= 2 && avg(worst) > 0;
  return [
    `AÇILIŞ KARNESİ (temiz başlangıçtan beri, ${sc.length} video; geçme oranı = videoyu ilk saniyelerde geçenlerin yüzdesi):`,
    canCompare
      ? `Geçme oranı %${RED_MIN} ve altında kalan ${good.length} video ortalama ${avg(good)} izlendi; %${RED_MIN} üstündeki ${sc.filter((r) => r.grade === 'kirmizi').length} video ortalama ${avg(worst)} izlendi (${(avg(good) / avg(worst)).toFixed(1)} kat).`
      : 'Henüz karşılaştırma yapacak kadar örnek yok; bu yüzden her öneriyi "deney" olarak etiketle.',
    best.length ? `En iyi açılışlar (bu videoların açılış yapısını farklı konularla tekrar et):\n${best.map(line).join('\n')}` : 'Veride kanıtlı kazanan açılış yok.',
    worst.length ? `Tutmayan açılışlar (bu yapıları tekrar etme):\n${worst.map(line).join('\n')}` : '',
    'ELLE İNCELEME NOTU (26.11.2026, veriden hesaplanmadı): en çok izlenen iki videoda ilk karede el ürünü takıyordu ve ekranda numaralı kısa adım vardı; tutmayanların çoğu ayakta konuşarak ya da reklam cümlesiyle açılıyordu. Önerilerde flow\'un 1. adımını ürün hareketi yap ve kanıt alanına hangi örneğe dayandığını yaz.',
  ].filter(Boolean).join('\n');
}

/** Çekim listesi: tutan formatın farklı cam/ürün varyasyonları (yapay zekâ harcamadan, sabit kalıp) */
const VARIATIONS = [
  ['Cam balkona kancalı takma', 'İlk kare: elin kancayı profile takıyor. 3 numaralı adım, 15–20 sn.'],
  ['PVC pencereye vidalı takma', 'İlk kare: vidayı kasaya sıkıyorsun. 3 numaralı adım, 15–20 sn.'],
  ['Sürgülü cama takma', 'İlk kare: perdeyi sürgülü kanada yerleştiriyorsun. Adım adım, konuşma arkadan.'],
  ['Kapı camına takma', 'İlk kare: kapı camında perdeyi çekip bırakıyorsun. Sonra takma adımları.'],
  ['Ölçü alma (3 nokta)', 'İlk kare: metre camın üstünde. "1 ÜST · 2 ORTA · 3 ALT" adımları.'],
  ['Sökme ve yıkama için çıkarma', 'İlk kare: perdeyi tek hareketle söküyorsun. 2–3 adım.'],
  ['Geniş pencereye çift perde', 'İlk kare: iki perdeyi ortada birleştiriyorsun.'],
  ['Kutudan çıkarıp 1 dakikada takma', 'İlk kare: koliden perdeyi çıkarıyorsun, kronometre ekranda.'],
];
async function shootList(ws: string) {
  const missing = await q<any>(`SELECT id, title, scheduled_at FROM content_items WHERE workspace_id=$1 AND ab_parent_id IS NULL AND format IN ('reels_script','video_post') AND status IN ('approved','scheduled') AND video_key IS NULL AND scheduled_at > now() ORDER BY scheduled_at LIMIT 10`, [ws]);
  const week = Math.floor(Date.now() / (7 * 864e5));
  const picks = [0, 1, 2, 3, 4, 5].map((i) => VARIATIONS[(week * 3 + i) % VARIATIONS.length]);
  return { missing, variations: picks.map(([title, how]) => ({ title, how })) };
}

// Pazartesi sabahı çekim listesi bildirimi (haftada bir)
registerJob('shoot_list', async () => {
  const ist = new Date(Date.now() + 3 * 3600 * 1000);
  if (ist.getUTCDay() !== 1 || ist.getUTCHours() < 8) return;
  const wk = ist.toISOString().slice(0, 10);
  for (const w of await q<any>(`SELECT DISTINCT workspace_id id FROM ig_accounts`)) {
    const paused = await one<any>(`SELECT ai_paused FROM workspaces WHERE id=$1`, [w.id]).catch(() => null);
    if (paused?.ai_paused) continue;
    const l = await shootList(w.id);
    const h = await hookScores(w.id);
    const body = `Geçen 60 gün: ${h.summary.yesil} video tuttu, ${h.summary.kirmizi} tutmadı. Bu hafta çek: ${l.variations.map((v) => v.title).join(' · ')}. Hepsi ilk karede ürün hareketiyle başlasın.${l.missing.length ? ` Takvimde videosu eksik ${l.missing.length} içerik var.` : ''}`;
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'shoot_list','📋 Bu haftanın çekim listesi',$2,'/karne',$3) ON CONFLICT (workspace_id,dedupe_key) DO NOTHING`, [w.id, body, `shoot:${wk}`]);
  }
});

const REFRESHABLE = ['google_ads', 'ga4', 'tiktok', 'youtube', 'pinterest', 'x'];
async function health(ws: string) {
  const conns = await q<any>(`SELECT provider, status, display_name, last_sync_at, last_error, token_expires_at, scopes FROM connections WHERE workspace_id=$1 ORDER BY provider`, [ws]);
  const connections = conns.map((c) => {
    const dateExpired = c.token_expires_at && new Date(c.token_expires_at) < new Date() && !REFRESHABLE.includes(c.provider);
    const ok = c.status === 'connected' && !dateExpired;
    return { provider: c.provider, name: c.display_name, ok, status: ok ? 'connected' : c.status === 'connected' ? 'expired' : c.status, last_sync_at: c.last_sync_at, error: ok ? null : c.last_error };
  });
  const has = (p: string) => connections.some((c) => c.provider === p && c.ok);
  const publishing = [
    { platform: 'Instagram', mode: 'manuel', note: 'Sen paylaşıyorsun; RGN AI saati gelince hatırlatır ve sonuçları ölçer.', ok: has('instagram') },
    { platform: 'Facebook', mode: 'instagram', note: 'Instagram kendisi paylaşıyor; RGN AI göndermez.', ok: true },
    { platform: 'TikTok', mode: has('tiktok') ? 'taslak' : 'kapali', note: has('tiktok') ? 'TikTok uygulama denetimi geçene kadar video taslak olarak gider; uygulamadan "paylaş"a basman gerekir.' : 'Bağlı değil.', ok: has('tiktok') },
    { platform: 'YouTube Shorts', mode: has('youtube') ? 'otomatik' : 'kapali', note: has('youtube') ? 'Otomatik paylaşılıyor.' : 'Bağlantı kopmuş: Entegrasyonlar sayfasından YouTube\'u yeniden bağla. Bağlanana kadar YouTube\'a video gitmez.', ok: has('youtube') },
    { platform: 'Threads', mode: has('threads') ? 'otomatik' : 'kapali', note: has('threads') ? 'Otomatik paylaşılıyor.' : 'Bağlı değil.', ok: has('threads') },
    { platform: 'Pinterest', mode: has('pinterest') ? 'otomatik' : 'kapali', note: has('pinterest') ? 'Otomatik paylaşılıyor.' : 'Henüz kurulmadı; Pinterest\'e video gitmiyor.', ok: has('pinterest') },
  ];
  const failed = await q<any>(
    `SELECT type, count(*)::int n, max(updated_at) last_at, (array_agg(left(last_error,160) ORDER BY updated_at DESC))[1] last_error
       FROM jobs WHERE (workspace_id=$1 OR workspace_id IS NULL) AND status='failed' AND updated_at > now() - interval '7 days' GROUP BY type ORDER BY n DESC LIMIT 20`,
    [ws],
  );
  const stuck = await one<any>(`SELECT count(*)::int n FROM jobs WHERE (workspace_id=$1 OR workspace_id IS NULL) AND status IN ('pending','running') AND run_after < now() - interval '30 minutes'`, [ws]);
  const w = await one<any>(`SELECT monthly_cost_limit_usd lim FROM workspaces WHERE id=$1`, [ws]);
  const u = await one<any>(`SELECT coalesce(sum(cost_usd),0)::float cost FROM usage_events WHERE workspace_id=$1 AND created_at >= date_trunc('month', now())`, [ws]);
  const now = new Date();
  const day = now.getUTCDate();
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const projected = +((u.cost / Math.max(1, day)) * daysInMonth).toFixed(2);
  const approvals = await one<any>(`SELECT count(*)::int n FROM approvals WHERE workspace_id=$1 AND status='pending'`, [ws]).catch(() => ({ n: null }));
  const socialFailed = await q<any>(`SELECT platform, count(*)::int n, (array_agg(left(error,140) ORDER BY updated_at DESC))[1] error FROM social_publish_jobs WHERE workspace_id=$1 AND status='failed' AND updated_at > now() - interval '14 days' GROUP BY platform`, [ws]);
  return {
    connections, publishing, failed_jobs: failed, stuck_jobs: stuck?.n ?? 0, social_failed: socialFailed,
    budget: { spent: +u.cost.toFixed(2), limit: Number(w?.lim ?? 0), projected, will_exceed: Number(w?.lim ?? 0) > 0 && projected > Number(w.lim) },
    pending_approvals: approvals?.n ?? null,
  };
}

// Paylaşımdan 24 saat sonra açılış notunu bildir (video başına bir kez)
registerJob('hook_score', async () => {
  const rows = await q<any>(
    `SELECT m.id, m.workspace_id, m.caption, m.skip_rate, m.views, m.avg_watch_time_ms FROM ig_media m
      WHERE (m.media_product_type='REELS' OR m.media_type='VIDEO') AND m.posted_at < now() - interval '24 hours' AND m.posted_at > now() - interval '4 days' AND m.skip_rate IS NOT NULL`,
  );
  for (const r of rows) {
    const g = gradeOf(r.skip_rate, r.views);
    if (g === 'veri_yok') continue;
    const s = pct(r.skip_rate);
    const t = String(r.caption ?? '').split('\n')[0].slice(0, 80) || 'Video';
    const title = g === 'yesil' ? `🟢 Açılış tuttu: ${t}` : g === 'sari' ? `🟡 Açılış orta: ${t}` : `🔴 Açılış tutmadı: ${t}`;
    const body = g === 'yesil'
      ? `İzleyicilerin yalnızca %${s}'i geçti, ${r.views ?? 0} izlenme. Bu açılışın yeni varyasyonlarını çek.`
      : g === 'sari'
        ? `İzleyicilerin %${s}'i geçti. İlk saniyeye ürün hareketi koyarak yeniden dene.`
        : `İzleyicilerin %${s}'i ilk saniyelerde geçti. Aynı açılışla bekleyen videoları paylaşmadan önce ilk saniyeyi ürün hareketiyle başlat.`;
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'hook_score',$2,$3,'/karne',$4) ON CONFLICT (workspace_id,dedupe_key) DO NOTHING`, [r.workspace_id, title, body, `hook:${r.id}`]);
  }
});
export const scheduleHookScore = async () => {
  const h = Math.floor(Date.now() / 3600000);
  await enqueue('hook_score', {}, { key: `hooksc:${h}`, maxAttempts: 1 }).catch(() => {});
  await enqueue('shoot_list', {}, { key: `shootl:${h}`, maxAttempts: 1 }).catch(() => {});
};

export async function registerKarne(app: FastifyInstance) {
  // Yorum soru-cevap hafızasını şimdi yenile
  app.post('/api/ws/qa-memory/rebuild', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const { buildQaMemory } = await import('./qamemory.js');
    return buildQaMemory(ctx.workspaceId);
  });
  app.get('/api/ws/karne', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const [hooks, h, shoot] = await Promise.all([hookScores(ctx.workspaceId), health(ctx.workspaceId), shootList(ctx.workspaceId)]);
    const last = hooks.reels.find((r) => r.grade !== 'veri_yok') ?? null;
    return { hooks, health: h, shoot, last };
  });
}
