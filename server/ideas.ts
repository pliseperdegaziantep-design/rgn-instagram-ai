import {isLegacyRun,isLegacyIdea,legacyRunSql} from './ig-schema.js';
// İçerik önerileri (Ferhat'ın talebi, 21.11.2026): hesabın gerçek Reels verisine ve marka hafızasına göre
// "kanıtlanmış" (tutmuş videonun geliştirilmiş tekrarı) ve "denenecek" (tek değişkenli deney) video fikirleri.
// Öneriler tablo halinde gösterilir; kullanıcı beğendiğini tarih seçip takvime alır (otomatik takvime yazılmaz).
import { ppgEnabled, generatePpg, studioProfile } from './ppg-generate.js';
import { registerInstagramMethod } from './ig-api.js';
import { displayIdea } from './ppg-series.js';
import { GOALS, chooseOpening, ppgScript, type Goal } from './ppg-studio.js';
import { SKOOL_RULES } from './skool.js';
import { hookLesson } from './karne.js';
import { assertAiAllowed } from './aigate.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one, tx } from './db.js';
import { wsAuth, bad, notFound, idParam } from './http.js';
import { audit } from './settings.js';
import { registerJob } from './jobs.js';
import { chat, costUsd } from './ai/provider.js';
import { zonedToUtc } from './time.js';
import { CAPTION_MARK } from './caption.js';
import { reelsStats } from './growth.js';
import { activeHooks, hookLibraryPrompt, scoreHooks, rewriteWeak, normDopamin, markUsed, typeLabel, type ScoredHook } from './hooklib.js';
import { monthlyBudgetOk } from './salesbot.js';

const SYS = `Sen perakende plise perde markası için çalışan kıdemli bir kısa video (Reels/TikTok/Shorts) içerik stratejistisin.
Görev: hesabın GERÇEK video istatistiklerine ve marka hafızasına dayanarak çekilecek video önerileri hazırlamak.

Kesin kurallar:
- "kanitli" öneri: verideki tutmuş bir videonun (yüksek izlenme, paylaşım, kaydetme ya da izlenme süresi) geliştirilmiş tekrarıdır. "evidence" alanına o videonun GERÇEK sayılarını verideki gibi yaz (ör. "1,4 Mn izlenme, Ara 2025 — vidalı plise elinde"). Veride olmayan sayı UYDURMA.
- "deney" öneri: kanıtlı formatlardan birinde TEK değişken değiştirir (kanca türü, ilk görüntü, süre, konu açısı) ya da marka hafızasında geçen rakip/trend bulgusunu uyarlar. "test_variable" alanına neyin test edildiğini yaz, "evidence" alanına dayanağını yaz.
- Takvimde zaten olan konuları tekrar önerme.
- Video sahibi kameraya konuşur; ilk saniyede el perdede, selam yok, logo sadece sonda. Kanca söz + ilk görüntü olarak yazılır.
- Başlık kutusu (beyaz kutu, siyah yazı) en fazla 6 kelime, büyük harf.
- Fiyat, ücret, rakamlı yalıtım iddiası yazma. Kancalı (delmeden) montaj YALNIZCA cam balkon; PVC/pimapen pencere vidalı. Seri adı "Honeycomp".
- Ödeme cümlesi gerekirse: "Ön ödeme yok; perdeniz elinize ulaşınca kapıda ödersiniz." Gaziantep'te keşif ücretsiz.
- Kapanış (sözlü CTA): "Kaybetmemek için kaydet, perde alacak birine gönder. Evinize şimdiden hayırlı olsun."
- caption: paylaşılacak açıklama; ana anahtar kelimeyle başlar (cam balkon perdesi / plise perde / delmeden perde), yorum sorusu içerir, en fazla 2 emoji, sonunda 3-5 hashtag.
- score: 1-100 arası, tutma ihtimali (kanıtın gücüne göre).
- flow içinde edit notları da olsun: boşluksuz tempo, en geç 10 sn'de bir görüntü/açı değişimi, kelime kelime altyazı.
- "hooks": KANCA KÜTÜPHANESİ'nden FARKLI türde 3 alternatif kanca (konuya uyarlanmış), her biri 5×20 kanca puanıyla ("puan"). En güçlüsü ilk sırada. 60 altı kancayı teslim etmeden yeniden yaz.
- "dopamin": senaryo iskeleti — risk → tek büyük soru → ters köşe (A beklerken B göster) → bir sonraki döngüyü açan yeni kanca. flow bu sırayı izler.
- Ürün görünen her plan GERÇEK çekimdir; yapay zekâ ile üretilmiş reklam videosu önerme.

${SKOOL_RULES}

Yanıtı YALNIZCA JSON dizi olarak ver:
[{"kind":"kanitli|deney","topic":"","hooks":[{"type":"merak|sonuc|problem|beklenti_kirma|hikaye_otorite|meydan_okuma|sayi","text":"","library_id":"","puan":{"netlik":0,"duygu":0,"kirilma":0,"onem":0,"vaat":0}}],"dopamin":{"risk":"","soru":"","ters_kose":"","yeni_kanca":""},"hook_a":"","hook_b":"","box_a":"","box_b":"","flow":"adım adım konuşma ve çekim akışı","why":"neden tutar (1-2 cümle)","evidence":"","test_variable":"","format":"konuşan kafa / elde ürün / önce-sonra / kronometre ...","duration_s":20,"question":"yorum sorusu","caption":"","score":80}]`;

function parse(t: string): any[] | null {
  const s = t.indexOf('[');
  const e = t.lastIndexOf(']');
  if (s < 0 || e <= s) return null;
  try {
    const j = JSON.parse(t.slice(s, e + 1));
    return Array.isArray(j) ? j : null;
  } catch {
    return null;
  }
}
const fmtN = (n: any) => (n == null ? '?' : Number(n) >= 1e6 ? (Number(n) / 1e6).toFixed(1).replace('.', ',') + ' Mn' : Number(n) >= 1e3 ? Math.round(Number(n) / 1e3) + ' B' : String(n));

async function generate(ws: string, runId: string, count: number, note?: string | null) {
  await assertAiAllowed(ws);
  const w = await one<any>(`SELECT name FROM workspaces WHERE id=$1`, [ws]);
  // reelsStats { reels: [...] } döndürür; önceden dizi sanıldığı için izlenme verisi istemlere hiç girmiyordu
  const rs: any = await reelsStats(ws).catch(() => null);
  const all: any[] = Array.isArray(rs) ? rs : Array.isArray(rs?.reels) ? rs.reels : [];
  const lesson = await hookLesson(ws).catch(() => '');
  const reels = [...(Array.isArray(all) ? all : [])].filter((r) => r.views != null).sort((x, y) => (y.views ?? 0) - (x.views ?? 0)).slice(0, 25);
  const vs = (Array.isArray(all) ? all : []).filter((r) => r.views != null && r.posted_at && Date.now() - new Date(r.posted_at).getTime() < 90 * 864e5).map((r) => +r.views).sort((a, b) => a - b);
  const med = vs.length ? { m: vs[Math.floor(vs.length / 2)] } : null;
  const docs = await q<any>(
    `SELECT title, raw_text FROM knowledge_sources WHERE workspace_id=$1 AND status='ready' AND (title ILIKE '%Reels%analiz%' OR title ILIKE '%öğrenme günlüğü%' OR title ILIKE '%Marka kitabı%' OR title ILIKE '%Çekim planı%' OR title ILIKE '%Haftalık içerik%') ORDER BY created_at DESC LIMIT 6`,
    [ws],
  ).catch(() => [] as any[]);
  const cal = await q<any>(`SELECT title FROM content_items WHERE workspace_id=$1 AND scheduled_at > now() - interval '3 days' AND format <> 'reply' ORDER BY scheduled_at LIMIT 40`, [ws]);
  const recent = await q<any>(`SELECT topic FROM content_ideas WHERE workspace_id=$1 AND source IS DISTINCT FROM 'ppg_ig11' AND created_at > now() - interval '14 days' LIMIT 60`, [ws]);
  const capNote = await one<any>(`SELECT caption_note FROM autopost_settings WHERE workspace_id=$1`, [ws]).catch(() => null);
  const lib = await activeHooks(ws).catch(() => [] as any[]);
  const libText = await hookLibraryPrompt(ws).catch(() => '');
  const user = [
    `Marka: ${w?.name ?? ''}`,
    capNote?.caption_note ? `MARKA KURALLARI:\n${capNote.caption_note}` : '',
    `Son 90 gün medyan izlenme: ${med?.m ? Math.round(med.m) : '?'}`,
    lesson,
    libText,
    reels.length
      ? `EN ÇOK İZLENEN REELS (RGN AI verisi):\n${reels.map((r, i) => `${i + 1}. ${String(r.posted_at ?? '').slice(0, 10)} · ${fmtN(r.views)} izlenme · ort. izlenme ${r.avg_watch_time_s ?? '?'} sn · geçme %${r.skip_rate ?? '?'} · ${r.shares ?? 0} paylaşım · ${r.saved ?? 0} kaydetme · kanca: ${String(r.ai_tags?.hook_text ?? '').slice(0, 60)} · konu: ${String(r.ai_tags?.topic ?? '').slice(0, 50)}`).join('\n')}`
      : '',
    ...docs.map((d) => `MARKA HAFIZASI — ${d.title}:\n${String(d.raw_text ?? '').slice(0, 3500)}`),
    cal.length ? `TAKVİMDE ZATEN OLANLAR (tekrar önerme):\n${cal.map((c) => '- ' + c.title).join('\n')}` : '',
    recent.length ? `SON 14 GÜNDE ÖNERİLENLER (farklı açılar bul):\n${recent.map((c) => '- ' + c.topic).join('\n')}` : '',
    note ? `Ekipten not: ${note}` : '',
  ].filter(Boolean).join('\n\n');
  // Uzun yanıt kesilmesin diye iki küçük parti: önce kanıtlılar, sonra deneyler
  const nK = Math.max(1, Math.round(count * 0.7));
  const parts: [string, number][] = [];
  for (let left = nK; left > 0; left -= 4) parts.push(['kanitli', Math.min(4, left)]);
  for (let left = Math.max(1, count - nK); left > 0; left -= 4) parts.push(['deney', Math.min(4, left)]);
  let arr: any[] = [];
  let last = '';
  for (const [kind, n] of parts) {
    const ask = `\n\nİstenen: tam ${n} adet "${kind}" öneri. En güçlüden zayıfa sırala. "flow" en fazla 6 kısa adım, her alan kısa ve net olsun.${arr.length ? `\nZaten önerilenler (tekrar etme): ${arr.map((x) => x.topic).join('; ')}` : ''}`;
    let got: any[] | null = null; let retryTruncated = false;
    for (let i = 0; i < 2 && !got; i++) {
      const r = await chat(SYS, user + ask + (i ? '\n\nÖNEMLİ: Yalnızca JSON dizi döndür, açıklama yazma.' : ''), { maxTokens: 10000 , ...(retryTruncated ? { effort: 'low' as const } : {})});
      retryTruncated = r.truncated === true;
      await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
        ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
      ]).catch(() => {});
      last = `${kind}: ${r.truncated ? 'kesildi' : 'tamam'}, ${r.text.length} karakter, ${r.outputTokens} token: ${r.text.slice(0, 120)}`;
      got = parse(r.text); if (!got?.length) got = null;
    }
    if (got) arr.push(...got.slice(0, n).map((x) => ({ ...x, kind })));
    else await q(`UPDATE content_idea_runs SET error=coalesce(error,'') || $2 WHERE id=$1`, [runId, last.slice(0, 200) + ' | ']).catch(() => {});
  }
  if (!arr?.length) throw new Error('Yapay zekâ önerileri okunamadı: ' + last);
  const bad = /\d[\d.,]*\s*(TL|₺)|honeycomb/i;
  const keep = arr.slice(0, count).filter((x) => !bad.test(JSON.stringify(x)));
  if (!keep.length) throw new Error('Uygun öneri üretilemedi.');
  if (keep.length < count) await q("UPDATE content_idea_runs SET error=coalesce(error,'') || $2 WHERE id=$1", [runId, ` ${keep.length}/${count} öneri üretildi.`]);
  // Her öneriye kütüphaneden 3 alternatif kanca: 5×20 puan, 60 altı yeniden yazılır (tek toplu çağrı, sonra kütüphane yedeği)
  const cards = keep.map((x) => ({ topic: String(x.topic ?? ''), hooks: scoreHooks(x.hooks, lib, `${x.topic ?? ''} ${x.flow ?? ''}`, [x.hook_a, x.hook_b].filter(Boolean)) as ScoredHook[] }));
  await rewriteWeak(ws, cards, lib, { ai: await monthlyBudgetOk(ws).catch(() => false) });
  let n = 0;
  for (const [i, x] of keep.entries()) {
    const hooks = cards[i].hooks;
    const s = (v: any, m: number) => (v == null ? null : String(v).trim().slice(0, m));
    await q(
      `INSERT INTO content_ideas(workspace_id,run_id,kind,topic,hook_a,hook_b,box_a,box_b,flow,why,evidence,test_variable,format,duration_s,question,caption,score,hooks,dopamin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [ws, runId, x.kind === 'deney' ? 'deney' : 'kanitli', s(x.topic, 200) || 'Video önerisi', s(hooks[0]?.text ?? x.hook_a, 400), s(hooks[1]?.text ?? x.hook_b, 400), s(x.box_a, 80), s(x.box_b, 80), s(x.flow, 3000), s(x.why, 600), s(x.evidence, 400), s(x.test_variable, 300), s(x.format, 120), Number.isFinite(+x.duration_s) ? Math.round(+x.duration_s) : null, s(x.question, 300), s(x.caption, 2200), Number.isFinite(+x.score) ? Math.max(1, Math.min(100, Math.round(+x.score))) : null, JSON.stringify(hooks), normDopamin(x.dopamin) ? JSON.stringify(normDopamin(x.dopamin)) : null],
    );
    await markUsed(ws, hooks);
    n++;
  }
  return n;
}

registerJob('ideas_generate', async (p: { workspaceId: string; runId: string; count: number; note?: string; ppgGoal?: Goal }) => {
  const parent=await one(legacyRunSql,[p.workspaceId,p.runId]);
  if(!isLegacyRun(parent,p.workspaceId,p.runId))return;
  try {
    const n = p.ppgGoal
      ? await generatePpg(p.workspaceId, p.runId, z.enum(GOALS).parse(p.ppgGoal), p.count, p.note)
      : await generate(p.workspaceId, p.runId, p.count, p.note);
    await q(`UPDATE content_idea_runs SET status='done', finished_at=now() WHERE id=$1`, [p.runId]);
    await q(`INSERT INTO notifications(workspace_id,kind,title,body,link) VALUES ($1,'ideas',$2,$3,'/icerik')`, [p.workspaceId, `${n} yeni içerik önerisi hazır`, p.ppgGoal ? 'Çekim planlarını ve alternatif açılışları inceleyin.' : 'İçerik stüdyosunda kanıtlanmış ve denenecek video önerilerini inceleyin.']).catch(() => {});
  } catch (e: any) {
    await q(`UPDATE content_idea_runs SET status='failed', error=$2, finished_at=now() WHERE id=$1`, [p.runId, p.ppgGoal ? 'Çekim planı oluşturulamadı. YZ bütçesini ve üretim koşullarını kontrol edin.' : String(e?.message ?? e).slice(0, 400)]);
  }
});

export const kindTitle = (k: string) => (k === 'deney' ? 'Deney' : k === 'sss' ? 'En çok sorulan' : 'Kanıtlı');
export function scriptBody(i: any) {
  if (i.source === 'ppg_v1') return ppgScript(i);
  const hooks: any[] = Array.isArray(i.hooks) ? i.hooks : [];
  const d = i.dopamin && typeof i.dopamin === 'object' ? i.dopamin : null;
  const lines = [
    `🎬 ÇEKİM SENARYOSU (paylaşılmaz)`,
    ``,
    `${kindTitle(i.kind).toLocaleUpperCase('tr-TR')} · ${i.topic}${i.format ? ' · ' + i.format : ''}${i.duration_s ? ' · ~' + i.duration_s + ' sn' : ''}`,
    i.faq?.question ? `MÜŞTERİ SORUSU: ${i.faq.question} (son 30 gün ${i.faq.count30}, 90 gün ${i.faq.count90} kez)` : '',
    i.evidence ? `KANIT: ${i.evidence}` : '',
    i.test_variable ? `TEST EDİLEN: ${i.test_variable}` : '',
    ``,
    `KANCA A: ${i.hook_a ?? ''}`,
    `KANCA B: ${i.hook_b ?? ''}`,
    hooks.length ? `KANCA SEÇENEKLERİ (5×20 puan):\n${hooks.map((h, n) => `${n + 1}) ${h.text} — ${typeLabel(h.type)}, ${h.score}/100`).join('\n')}` : '',
    d ? `DOPAMİN DÖNGÜSÜ:\n- Risk: ${d.risk}\n- Büyük soru: ${d.soru}\n- Ters köşe: ${d.ters_kose}\n- Yeni kanca: ${d.yeni_kanca}` : '',
    ``,
    `BAŞLIK KUTUSU A: ${i.box_a ?? ''}`,
    `BAŞLIK KUTUSU B: ${i.box_b ?? ''}`,
    ``,
    `KONUŞMA / AKIŞ:\n${i.flow ?? ''}`,
    i.question ? `\nYORUM SORUSU: ${i.question}` : '',
    `\nKAPANIŞ: Evinize şimdiden hayırlı olsun.`,
    `KURALLAR: İlk saniyede el perdede, selam yok, logo sadece sonda. Başlık kutusu (beyaz, siyah yazı) güvenli alanda, yüzü kapatmaz. Müzik yok (trend sesini sen eklersin). Fiyat söylenmez.`,
    ``,
    CAPTION_MARK,
    ``,
    i.caption ?? i.topic,
  ];
  return lines.filter((l) => l !== '').join('\n').replace(new RegExp(`\n${CAPTION_MARK}`), `\n\n${CAPTION_MARK}\n`);
}

export async function registerIdeas(app: FastifyInstance) {
  registerInstagramMethod(app);
  app.get('/api/ws/ideas', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const run = await one<any>(`SELECT id,status,error,created_at,finished_at FROM content_idea_runs r WHERE workspace_id=$1 AND (to_jsonb(r)->>'ig_request') IS NULL AND note IS DISTINCT FROM 'sss' ORDER BY created_at DESC LIMIT 1`, [ctx.workspaceId]);
    const { ppg, accountId } = await studioProfile(ctx.workspaceId);
    const items = await q<any>(
      `SELECT i.*, c.scheduled_at FROM content_ideas i LEFT JOIN content_items c ON c.id=i.content_item_id
        WHERE i.workspace_id=$1 AND i.source IS DISTINCT FROM 'ppg_ig11' AND (i.status='new' OR (i.status='scheduled' AND i.created_at > now() - interval '14 days'))
        ORDER BY (i.status='new') DESC, CASE WHEN $2 AND i.source='ppg_v1' THEN i.run_id=$3::uuid ELSE false END DESC NULLS LAST,
          (i.kind='kanitli') DESC, i.score DESC NULLS LAST, i.created_at DESC LIMIT 60`,
      [ctx.workspaceId, ppg, run?.id ?? null],
    );
    return { run, items: ppg ? items.map(i => ({ ...displayIdea(i, ppg), score_version: 'legacy-unknown' })) : items, ppg, ppgMetrics: !!accountId };
  });
  app.post('/api/ws/ideas/generate', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const b = z.object({ count: z.number().int().min(3).max(14).optional(), ppgGoal: z.enum(GOALS).optional(), note: z.string().trim().max(400).optional() }).parse(req.body ?? {});
    const ppg = await ppgEnabled(ctx.workspaceId);
    if (ppg) throw bad('Yeni Instagram üretimi için İçerik sayfasını yenile.');
    if (b.ppgGoal && !ppg) throw bad('Plise Perde Gaziantep çalışma alanı doğrulanamadı. Sayfayı yenileyin.');
    const result = await tx(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`ideas:${ctx.workspaceId}`]);
      const busy = await client.query(
        "SELECT r.id FROM content_idea_runs r WHERE r.workspace_id=$1 AND (to_jsonb(r)->>'ig_request') IS NULL AND r.status='running' AND (r.created_at > now() - interval '6 minutes' OR EXISTS (SELECT 1 FROM jobs j WHERE j.idempotency_key='ideas:' || r.id::text AND j.type='ideas_generate' AND j.status IN ('pending','running'))) ORDER BY r.created_at DESC LIMIT 1",
        [ctx.workspaceId],
      );
      if (busy.rows[0]) return { run_id: busy.rows[0].id, already: true };
      const r = await client.query('INSERT INTO content_idea_runs(workspace_id,note) VALUES ($1,$2) RETURNING id', [ctx.workspaceId, b.note ?? null]);
      const runId = r.rows[0].id;
      await client.query(
        'INSERT INTO jobs(type,payload,workspace_id,idempotency_key,max_attempts,run_after) VALUES ($1,$2,$3,$4,$5,now())',
        ['ideas_generate', { workspaceId: ctx.workspaceId, runId, count: b.count ?? 10, note: b.note }, ctx.workspaceId, `ideas:${runId}`, 1],
      );
      return { run_id: runId };
    });
    if (!result.already) await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'ideas.generate', targetId: result.run_id });
    return result;
  });
  app.post('/api/ws/ideas/:id/schedule', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const b = z.object({ local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), timezone: z.string().max(64).optional(), opening: z.number().int().min(0).max(2).optional() }).parse(req.body);
    const row = await one<any>(`SELECT * FROM content_ideas WHERE id=$1 AND workspace_id=$2`, [idParam(req), ctx.workspaceId]);
    if (!isLegacyIdea(row)) throw notFound();
    if (row.status === 'scheduled' && row.content_item_id) throw bad('Bu öneri zaten takvimde.');
    const at = zonedToUtc(b.local, b.timezone ?? ctx.timezone ?? 'Europe/Istanbul');
    if (new Date(at).getTime() < Date.now() - 60000) throw bad('Geçmiş bir tarih seçtiniz.');
    const isPpg = row.source === 'ppg_v1';
    const ppg = await ppgEnabled(ctx.workspaceId);
    if (isPpg && !ppg) throw bad('Plise Perde Gaziantep çalışma alanı doğrulanamadı.');
    if (ppg && row.status !== 'new') throw bad('Bu öneri artık etkin değil.');
    const i = displayIdea(row, ppg);
    const body = scriptBody(isPpg ? chooseOpening(i, b.opening ?? 0) : i);
    const title = `${isPpg && i.kind === 'kanitli' ? 'Referanslı' : kindTitle(i.kind)} · ${i.topic}`.slice(0, 200);
    const c = await one<any>(
      `INSERT INTO content_items(workspace_id,title,format,channel,status,body,scheduled_at,created_by,auto_publish,goal) VALUES ($1,$2,'reels_script','instagram','approved',$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.workspaceId, title, body, at, ctx.userId, !isPpg, i.why ?? null],
    );
    await q(`INSERT INTO content_versions(workspace_id,content_item_id,version,title,body,edited_by) VALUES ($1,$2,1,$3,$4,$5)`, [ctx.workspaceId, c.id, title, body, ctx.userId]).catch(() => {});
    await q(`UPDATE content_ideas SET status='scheduled', content_item_id=$2 WHERE id=$1`, [i.id, c.id]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'ideas.schedule', targetId: i.id, meta: { content_id: c.id, at } });
    return { content_id: c.id, scheduled_at: at };
  });
  app.post('/api/ws/ideas/:id/dismiss', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const r = await one(`UPDATE content_ideas SET status='dismissed' WHERE id=$1 AND workspace_id=$2 AND source IS DISTINCT FROM 'ppg_ig11' AND status='new' RETURNING id`, [idParam(req), ctx.workspaceId]);
    if (!r) throw notFound();
    return { ok: true };
  });
}
