// Deneme Reels otomasyonu (Ferhat'ın talebi, 22.11.2026)
// 1) Yüklenen Reels önce Instagram'da "deneme" (Trial Reel, graduation_strategy=SS_PERFORMANCE) olarak paylaşılır:
//    önce takipçi olmayanlara gösterilir, iyi giderse Instagram kendisi takipçilere açar.
// 2) 24 saatte bir ön bakış, 48. saatte karar: hesabın medyanına göre tuttu / tutmadı.
// 3) Tuttuysa diğer platformlara (Facebook, YouTube, TikTok, Threads) dağıtılır.
// 4) Tutmadıysa video yeniden derlenir (ilk saniyeler kısaltılır, B kancası ekrana yazılır, açıklama yeniden yazılır)
//    ve ertesi gün 19:00'da yeni deneme olarak tekrar paylaşılır. En fazla trial_max_rounds deneme.
import { SKOOL_RULES } from './skool.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { q, one } from './db.js';
import { config } from './config.js';
import { enqueue, registerJob } from './jobs.js';
import { chat, costUsd } from './ai/provider.js';
import { zonedToUtc } from './time.js';
import { CAPTION_MARK, captionOf } from './caption.js';
import { queueCrossPosts } from './social.js';
import * as G from './meta/graph.js';
import { decrypt, bad } from './http.js';

const TZ = 'Europe/Istanbul';
const H = 3600e3;
const req = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));

function ffmpegPath(): string | null {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const p = req('ffmpeg-static');
    if (p && fs.existsSync(p)) return p;
  } catch {
    /* paket yok */
  }
  for (const p of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg']) if (fs.existsSync(p)) return p;
  return null;
}
function fontPath() {
  for (const p of [path.join(HERE, 'assets', 'Poppins-Bold.ttf'), path.join(process.cwd(), 'server', 'assets', 'Poppins-Bold.ttf'), path.join(HERE, '..', 'server', 'assets', 'Poppins-Bold.ttf')]) if (fs.existsSync(p)) return p;
  return null;
}
function run(bin: string, args: string[], timeoutMs = 10 * 60e3): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('close', (code) => {
      clearTimeout(t);
      code === 0 ? res() : rej(new Error('ffmpeg: ' + err.slice(-300)));
    });
    p.on('error', rej);
  });
}

/** Yayın anında: içerik deneme olarak mı paylaşılacak? (içerikte seçim yoksa marka ayarı, varsayılan açık) */
export async function isTrial(contentId: string): Promise<boolean> {
  const c = await one<any>(`SELECT c.trial, c.workspace_id, c.ab_role, coalesce(c.media_kind,'reels') kind FROM content_items c WHERE c.id=$1`, [contentId]);
  if (!c || c.kind !== 'reels') return false;
  if (c.ab_role === 'B') return true;
  if (c.trial != null) return !!c.trial;
  const s = await one<any>(`SELECT trial_default FROM autopost_settings WHERE workspace_id=$1`, [c.workspace_id]).catch(() => null);
  return s?.trial_default ?? true;
}

async function igToken(ws: string) {
  const a = await one<any>(`SELECT a.* FROM ig_accounts a JOIN connections c ON c.id=a.connection_id WHERE a.workspace_id=$1 AND c.status='connected' ORDER BY a.created_at LIMIT 1`, [ws]);
  if (!a) return null;
  return { a, token: decrypt(a.page_token_enc) };
}

function median(xs: number[]) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

// ---------------- Takip ----------------
registerJob('trial_check', async () => {
  const items = await q<any>(
    `SELECT c.*, j.updated_at published_at FROM content_items c JOIN ig_publish_jobs j ON j.content_item_id=c.id AND j.status='published'
      WHERE c.trial_status='testing' AND c.ig_media_id IS NOT NULL AND j.updated_at < now() - interval '22 hours'
        AND (c.trial_checked_at IS NULL OR c.trial_checked_at < now() - interval '6 hours') LIMIT 20`,
  );
  for (const c of items) {
    try {
      await evaluate(c);
    } catch (e: any) {
      console.error('[trial] değerlendirme', c.id, e?.message);
      await q(`UPDATE content_items SET trial_checked_at=now(), trial_result = coalesce(trial_result,'{}'::jsonb) || jsonb_build_object('error', $2::text) WHERE id=$1`, [c.id, String(e?.message ?? e).slice(0, 200)]);
    }
  }
});

/** Bir Reels'in performansını hesap medyanıyla kıyaslar. */
async function measure(ws: string, igMediaId: string, publishedAt: string | Date) {
  const t = await igToken(ws);
  if (!t) return null;
  const { values } = await G.mediaInsights(igMediaId, t.token);
  const views = Number(values.views ?? 0);
  const skip = values.reels_skip_rate != null ? Number(values.reels_skip_rate) : null;
  const avgW = values.ig_reels_avg_watch_time != null ? Number(values.ig_reels_avg_watch_time) / 1000 : null;
  const shares = Number(values.shares ?? 0);
  const saved = Number(values.saved ?? 0);
  // Kıyas: son 90 günün olgun (≥2 gün) Reels'leri
  const base = await q<any>(
    `SELECT views, skip_rate FROM ig_media WHERE workspace_id=$1 AND (media_product_type='REELS' OR media_type='VIDEO') AND views IS NOT NULL AND posted_at < now() - interval '2 days' AND posted_at > now() - interval '90 days'`,
    [ws],
  );
  const medV = median(base.map((b) => +b.views)) ?? 1000;
  const medS = median(base.filter((b) => b.skip_rate != null).map((b) => +b.skip_rate));
  const ageH = (Date.now() - new Date(publishedAt).getTime()) / H;
  const ratio = +(views / Math.max(1, medV)).toFixed(2);
  const goodSkip = skip == null || medS == null || skip <= medS + 5;
  const engage = shares + saved >= Math.max(5, views * 0.004);
  const won = (ratio >= 1 && goodSkip) || (ratio >= 0.8 && engage);
  const result = { views, median_views: Math.round(medV), ratio, skip_rate: skip, median_skip: medS, avg_watch_s: avgW, shares, saved, age_h: Math.round(ageH), checked_at: new Date().toISOString() };
  return { won, result, views, ratio, medV, ageH };
}

async function evaluate(c: any) {
  const ws = c.workspace_id;
  const m = await measure(ws, c.ig_media_id, c.published_at);
  if (!m) return;
  const { won, result, views, ratio, medV, ageH } = m;
  if (won) {
    await q(`UPDATE content_items SET trial_status='tuttu', trial_result=$2, trial_checked_at=now() WHERE id=$1`, [c.id, JSON.stringify(result)]);
    // Kazanan video diğer platformlara dağıtılır
    await queueCrossPosts(ws, c.id, new Date(Date.now() + 60e3).toISOString()).catch(() => {});
    await note(ws, c.ab_parent_id ?? c.id, `${c.ab_role === 'B' ? 'B kancası' : 'Deneme'} tuttu: ${cleanTitle(c.title)}`, `${views} izlenme (hesap medyanının ${ratio} katı). Instagram takipçilere açar; video Facebook, YouTube, TikTok ve Threads'e de gönderildi.`);
    return;
  }
  // B kancası: kararı ertesi gün (ilk ölçümde) ver; tutmazsa yeniden derleme yok, A zaten her yerde paylaşıldı
  if (c.ab_role === 'B') {
    await q(`UPDATE content_items SET trial_status='bitti', trial_result=$2, trial_checked_at=now() WHERE id=$1`, [c.id, JSON.stringify(result)]);
    await note(ws, c.ab_parent_id ?? c.id, `B kancası tutmadı: ${cleanTitle(c.title)}`, `${views} izlenme (hesap medyanı ${Math.round(medV)}). B kancası takipçilere ve diğer platformlara gönderilmedi; A kancası zaten bütün platformlarda yayında.`);
    return;
  }
  if (ageH < 46) {
    // 24. saat ön bakış: karar 48. saatte
    await q(`UPDATE content_items SET trial_result=$2, trial_checked_at=now() WHERE id=$1`, [c.id, JSON.stringify({ ...result, interim: true })]);
    return;
  }
  const s = await one<any>(`SELECT trial_max_rounds FROM autopost_settings WHERE workspace_id=$1`, [ws]).catch(() => null);
  const max = s?.trial_max_rounds ?? 3;
  if ((c.trial_round ?? 1) >= max) {
    await q(`UPDATE content_items SET trial_status='bitti', trial_result=$2, trial_checked_at=now() WHERE id=$1`, [c.id, JSON.stringify(result)]);
    await note(ws, c.id, `Deneme tutmadı (son deneme): ${cleanTitle(c.title)}`, `${max} denemede de hesap medyanına ulaşmadı (${views} izlenme). Bu konuyu yeni bir çekimle denemek gerekiyor.`);
    return;
  }
  await q(`UPDATE content_items SET trial_status='tutmadi', trial_result=$2, trial_checked_at=now() WHERE id=$1`, [c.id, JSON.stringify(result)]);
  await enqueue('trial_recompile', { contentId: c.id }, { workspaceId: ws, key: `trialre:${c.id}`, maxAttempts: 2 });
}

const cleanTitle = (t: string) => String(t ?? '').replace(/^(B kanca · )?(Deneme \d+ · )?(Kanıtlı|Tutmuş|Deney)\s*·\s*(Hafta \d+\s*·\s*)?(\d+\s*·\s*)?/i, '');

async function note(ws: string, id: string, title: string, body: string) {
  await q(`INSERT INTO notifications(workspace_id,kind,title,body,link) VALUES ($1,'trial',$2,$3,$4)`, [ws, title.slice(0, 200), body.slice(0, 900), `/icerik/${id}`]).catch(() => {});
}

// ---------------- Yeniden derleme ----------------
function pick(body: string, label: string) {
  const m = String(body ?? '').match(new RegExp(`${label}\\s*:\\s*(.+)`, 'i'));
  return m ? m[1].replace(/^\(.*?\)\s*/, '').replace(/["“”]/g, '').trim() : '';
}

async function newHook(c: any, result: any) {
  const body = String(c.body ?? '');
  const tried = [pick(body, 'SARI KUTU A'), pick(body, 'SARI KUTU B'), ...(c.trial_result?.tried_boxes ?? [])].filter(Boolean);
  const sys = `Kısa video (Reels) kanca uzmanısın. Tutmayan bir videonun yeniden denemesi için yeni bir ekran yazısı ve açıklama yazacaksın.
Kurallar: ekran yazısı en fazla 5 kelime, BÜYÜK HARF, merak uyandırır, yanıltmaz; fiyat yok; kancalı (delmeden) montaj sadece cam balkon içindir; seri adı Honeycomp.
Daha önce denenen yazıları tekrar etme. Açıklama: ana anahtar kelimeyle başlar (cam balkon perdesi / plise perde), yorum sorusu içerir, en fazla 2 emoji, sonunda 3-5 hashtag, fiyat yok.
Yalnızca JSON: {"box":"","caption":""}

${SKOOL_RULES}`;
  const user = `Video senaryosu ve açıklaması:\n${body.slice(0, 3000)}\n\nDenenen ekran yazıları: ${tried.join(' | ') || '(yok)'}\nSonuç: ${result.views} izlenme, medyan ${result.median_views}, geçme oranı %${result.skip_rate ?? '?'} (medyan %${result.median_skip ?? '?'}).`;
  try {
    const r = await chat(sys, user, { maxTokens: 1500 });
    await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
      c.workspace_id, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
    ]).catch(() => {});
    const j = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
    const box = String(j.box ?? '').toUpperCase().trim().slice(0, 40);
    const caption = String(j.caption ?? '').trim().slice(0, 2200);
    if (box && !/\d[\d.,]*\s*(TL|₺)/i.test(box + caption)) return { box, caption, tried };
  } catch {
    /* yedek */
  }
  const fallback = pick(body, 'SARI KUTU B') || 'BUNU KİMSE SÖYLEMİYOR';
  return { box: fallback.toUpperCase().slice(0, 40), caption: captionOf(body), tried };
}

function wrap(t: string, n = 18) {
  const words = t.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > n && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3).join('\n');
}

registerJob('trial_recompile', async (p: { contentId: string }) => {
  const c = await one<any>(`SELECT * FROM content_items WHERE id=$1`, [p.contentId]);
  if (!c || c.trial_status !== 'tutmadi' || !c.video_key) return;
  const ws = c.workspace_id;
  const exists = await one(`SELECT 1 FROM content_items WHERE trial_parent_id=$1`, [c.id]);
  if (exists) return;
  const hook = await newHook(c, c.trial_result ?? {});
  const bin = ffmpegPath();
  const font = fontPath();
  if (!bin || !font) {
    await q(`UPDATE content_items SET trial_status='elle' WHERE id=$1`, [c.id]);
    await note(ws, c.id, `Deneme tutmadı, video elle yeniden düzenlenmeli: ${cleanTitle(c.title)}`, `Sunucuda video düzenleyici bulunamadı. Önerilen yeni ekran yazısı: "${hook.box}". Videoyu bu yazıyla düzenleyip karta yeniden yükleyin.`);
    return;
  }
  const src = path.join(config.storageDir, c.video_key);
  const ext = path.extname(c.video_key) || '.mp4';
  const key = path.join(ws, 'video', `${crypto.randomUUID()}${ext === '.mov' ? '.mp4' : ext}`);
  const dest = path.join(config.storageDir, key);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const txt = path.join(path.dirname(dest), `${crypto.randomUUID()}.txt`);
  await fsp.writeFile(txt, wrap(hook.box));
  // Yeni derleme: ilk 0,6 sn kesilir (daha hızlı giriş), ilk 3 sn'de ekranın üst güvenli alanına yeni kanca yazısı
  const ff = (p: string) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const vf = `drawtext=fontfile='${ff(font)}':textfile='${ff(txt)}':fontsize=h*0.048:fontcolor=0xFFC400:line_spacing=12:box=1:boxcolor=black@0.88:boxborderw=28:x=(w-text_w)/2:y=h*0.20:enable='lt(t,3)'`;
  try {
    await run(bin, ['-y', '-ss', '0.6', '-i', src, '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', dest]);
  } finally {
    await fsp.rm(txt, { force: true });
  }
  // Ertesi gün 19:00 (Instagram'ın aynı videoyu hemen tekrar görmemesi için en az 20 saat sonra)
  const tomorrow = new Date(Date.now() + 20 * H).toLocaleDateString('sv-SE', { timeZone: TZ });
  const at = zonedToUtc(`${tomorrow}T19:00`, TZ);
  const round = (c.trial_round ?? 1) + 1;
  const scriptPart = String(c.body ?? '').includes(CAPTION_MARK) ? String(c.body).slice(0, String(c.body).indexOf(CAPTION_MARK)).trim() : '';
  const body = `${scriptPart ? scriptPart + '\n' : ''}YENİDEN DERLEME (${round}. deneme): ilk 0,6 sn kesildi, ekrana yeni kanca yazıldı: "${hook.box}"\n\n${CAPTION_MARK}\n\n${hook.caption}`;
  const title = `Deneme ${round} · ${cleanTitle(c.title)}`.slice(0, 200);
  const n = await one<any>(
    `INSERT INTO content_items(workspace_id,title,format,channel,status,body,scheduled_at,created_by,auto_publish,video_key,trial,trial_round,trial_parent_id,goal)
     VALUES ($1,$2,'reels_script','instagram','approved',$3,$4,$5,true,$6,true,$7,$8,$9) RETURNING id`,
    [ws, title, body, at, c.created_by, key, round, c.id, c.goal],
  );
  await q(`UPDATE content_items SET trial_status='yeniden', trial_result = coalesce(trial_result,'{}'::jsonb) || jsonb_build_object('next_id', $2::text, 'tried_boxes', $3::jsonb) WHERE id=$1`, [c.id, n.id, JSON.stringify([...hook.tried, hook.box])]);
  const { queuePublish } = await import('./meta/instagram.js');
  await queuePublish(ws, null, n.id).catch(async (e: any) => {
    await note(ws, n.id, 'Yeniden derlenen video sıraya alınamadı', String(e?.message ?? e));
  });
  await note(ws, n.id, `Tutmadı, yeniden derlendi: ${cleanTitle(c.title)}`, `${c.trial_result?.views ?? '?'} izlenme (medyan ${c.trial_result?.median_views ?? '?'}). Yeni kanca "${hook.box}" ile ${round}. deneme ${tomorrow} 19:00'da paylaşılacak.`);
});

// ---------------- A/B kanca ----------------
const AB_GAP_MIN = 15; // B, A'dan 15 dk sonra paylaşılır

/** B kancası videosunu ana içeriğin alt içeriği olarak YEDEKTE tutar (Ferhat, 24.11.2026: "B sadece A tutmazsa").
 *  A paylaşıldıktan ~24 saat sonra ölçülür; A hesap ortalamasının altında kalırsa B, ilk boş güne Instagram denemesi olarak planlanır. */
export async function upsertB(ws: string, userId: string, parentId: string, videoKey: string) {
  const p = await one<any>(`SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2`, [parentId, ws]);
  if (!p) throw bad('İçerik bulunamadı.');
  if (p.ab_role) throw bad('B kancası yalnızca ana içeriğe yüklenebilir.');
  const title = `B kanca · ${p.title}`.slice(0, 200);
  const ch = await one<any>(`SELECT id, status FROM content_items WHERE ab_parent_id=$1 AND ab_role='B'`, [parentId]);
  if (ch && ch.status !== 'draft') throw bad('B kancası zaten paylaşıma alındı; değiştirilemez.');
  if (!ch) {
    const r = await one<any>(
      `INSERT INTO content_items(workspace_id,title,format,channel,status,body,created_by,auto_publish,video_key,trial,trial_status,ab_parent_id,ab_role,goal,seo)
       VALUES ($1,$2,'reels_script','instagram','draft',$3,$4,true,$5,true,'bekliyor',$6,'B',$7,$8) RETURNING id`,
      [ws, title, p.body, userId, videoKey, parentId, p.goal, p.seo],
    );
    return { ok: true, b_id: r.id, waiting: true };
  }
  await q(`UPDATE content_items SET video_key=$2, body=$3, title=$4, trial_status='bekliyor', updated_at=now() WHERE id=$1`, [ch.id, videoKey, p.body, title]);
  return { ok: true, b_id: ch.id, waiting: true };
}

/** Saatte bir: paylaşılmış A videolarını ~24 saatte ölç; tutmadıysa yedekteki B'yi deneme olarak planla. */
async function abCheck() {
  const rows = await q<any>(
    `SELECT p.id, p.workspace_id, p.title, p.ig_media_id, j.updated_at published_at, ch.id b_id, ch.created_by
       FROM content_items ch JOIN content_items p ON p.id=ch.ab_parent_id
       LEFT JOIN ig_publish_jobs j ON j.content_item_id=p.id AND j.status='published'
      WHERE ch.ab_role='B' AND ch.trial_status='bekliyor' AND ch.status='draft' AND ch.video_key IS NOT NULL
        AND p.status='published' AND coalesce(j.updated_at, p.scheduled_at) < now() - interval '22 hours'
        AND (ch.trial_checked_at IS NULL OR ch.trial_checked_at < now() - interval '6 hours') LIMIT 10`,
  );
  for (const r of rows) {
    await q(`UPDATE content_items SET trial_checked_at=now() WHERE id=$1`, [r.b_id]);
    if (!r.ig_media_id) {
      await note(r.workspace_id, r.id, `A videosu ölçülemedi: ${cleanTitle(r.title)}`, 'A videosu RGN AI üzerinden paylaşılmadığı için performansı ölçülemedi. B kancası yedekte bekliyor; istersen kartından elle planlayabilirsin.');
      continue;
    }
    const m = await measure(r.workspace_id, r.ig_media_id, r.published_at).catch(() => null);
    if (!m) continue;
    await q(`UPDATE content_items SET trial_result = coalesce(trial_result,'{}'::jsonb) || jsonb_build_object('a_result', $2::jsonb) WHERE id=$1`, [r.b_id, JSON.stringify(m.result)]);
    if (m.won) {
      await q(`UPDATE content_items SET trial_status='gerek_yok' WHERE id=$1`, [r.b_id]);
      await note(r.workspace_id, r.id, `A kancası tuttu: ${cleanTitle(r.title)}`, `${m.views} izlenme (hesap medyanının ${m.ratio} katı). B kancası paylaşılmayacak, yedekte kaldı.`);
      continue;
    }
    const { queuePublish } = await import('./meta/instagram.js');
    await q(`UPDATE content_items SET status='approved', scheduled_at=now() + interval '2 minutes', trial=true, trial_status=NULL WHERE id=$1`, [r.b_id]);
    const qp = await queuePublish(r.workspace_id, r.created_by ?? null, r.b_id).catch(async (e: any) => {
      await note(r.workspace_id, r.id, 'B kancası planlanamadı', String(e?.message ?? e));
      return null;
    });
    if (qp) await note(r.workspace_id, r.id, `A tutmadı, B kancası deneniyor: ${cleanTitle(r.title)}`, `A: ${m.views} izlenme (medyan ${Math.round(m.medV)}). B kancası ${new Date(qp.publish_at).toLocaleString('tr-TR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' })} Instagram'da deneme olarak paylaşılacak; tutarsa her yere gider.`);
  }
}
registerJob('ab_check', abCheck);

/** Eski "B, A'dan 15 dk sonra" senkronu kaldırıldı (24.11.2026). Geriye uyumluluk için boş. */
export async function syncAb() {}
