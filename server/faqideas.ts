import {isLegacyRun,legacyRunSql} from './ig-schema.js';
// "En çok sorulan" içerik fikirleri (Ferhat, 15.12.2026): müşterilerin en sık sorduğu sorulardan video önerisi.
// Kaynak: tüm kanallardaki gelen mesajlar (Instagram/Facebook/Threads/YouTube yorumları, DM, pazaryeri soruları,
// WhatsApp — kanal adı ne olursa olsun conversations/messages üzerinden otomatik dahil) + site sohbeti (chat_sessions).
// Benzer sorular Türkçe normalleştirmeyle kümelenir, son 30/90 güne göre sıralanır, fiyat soruları ALINMAZ.
// Öneriler içerik stüdyosundaki öneri tablosunda "En çok sorulan" etiketiyle çıkar; takvime almak Ferhat'ın kararıdır.
import type { FastifyInstance } from 'fastify';
import { q, one } from './db.js';
import { wsAuth } from './http.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';
import { chat, costUsd, aiStatus } from './ai/provider.js';
import { assertAiAllowed } from './aigate.js';
import { monthlyBudgetOk } from './salesbot.js';
import { activeHooks, hookLibraryPrompt, pickHooks, scoreHooks, rewriteWeak, normDopamin, fillTemplate, markUsed, type ScoredHook } from './hooklib.js';

// ---------- Türkçe normalleştirme ----------
export function normTr(s: string) {
  return String(s ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[\w.]+/g, ' ')
    .replace(/[^a-z0-9₺ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fiyat sorusu mu? (fiyat her zaman güncel listeden verilir; içerik fikri yapılmaz) */
export function isPriceQuestion(s: string) {
  const t = normTr(s);
  if (/₺|\d[\d.,]*\s*(tl|lira)\b|\b(tl|lira)\b/.test(t)) return true;
  if (/\b(fiyat\w*|ucret\w*|indirim\w*|kampanya\w*|pahali\w*|ucuz\w*|kac para|kaca\w*|kac tl|tutar\w*|taksit\w*)\b/.test(t)) return true;
  if (/\b(metrekare\w*|m2|cami|tanesi|adedi)\s*(kac|ne kadar)\b/.test(t)) return true;
  // "ne kadar" süre/ölçü için de kullanılır: yalnızca bu bağlamlar yoksa fiyat say
  if (/\bne kadar\b/.test(t) && !/\b(sur\w*|zaman|gun\w*|hafta\w*|dayan\w*|uzun\w*|genis\w*|buyuk\w*|olcu\w*|yuksek\w*|agir\w*|kalin\w*|sicak\w*|isi\w*|isik\w*|gecirir\w*|tutar mi)\b/.test(t)) return true;
  return false;
}

const QWORDS = /\b(mi|mu|misiniz|musunuz|miyim|muyum|midir|mudur|nasil|neden|niye|ne zaman|nerede|nereden|nereye|hangi\w*|kac|var mi|yok mu|olur mu|olmaz mi|yapiyor\w*|gonderiyor\w*|nedir|ne kadar)\b/;
export function isQuestion(s: string) {
  const raw = String(s ?? '').trim();
  if (raw.length < 8 || raw.length > 400) return false;
  if (!/\p{L}{3,}/u.test(raw)) return false;
  return raw.includes('?') || QWORDS.test(normTr(raw));
}

const STOP = new Set(
  'acaba ama ancak bana beni bir biz bize bu bunu bunun buna da de daha diye en gibi hem hep her hic icin ile ise kadar ki mi mu mı mü misiniz musunuz miyim ne neden nasil o olan olarak olur ona onu sey siz size sizin su sunu ve veya ya yani zaten merhaba selam iyi gunler hocam abi abla kardesim lutfen rica tesekkur tesekkurler sagolun var yok mi mu hangi kac nedir icin acaba bilgi almak istiyorum istiyoruz alabilir miyim olur olmaz yapiyor yapiyormusunuz bey hanim efendim evet hayir tamam'.split(' '),
);

/** Eş anlamlıları tek köke indirir (delmeden/delmesiz → delme, Almanya/Avrupa → yurtdisi …). */
export function canon(tok: string): string {
  if (/^(delme|delmes|delmed|delik|vidasiz|vidasiz)/.test(tok)) return 'delme';
  if (/^(kancal|kanca)/.test(tok)) return 'kanca';
  if (/^(kargo|gonder|gonderi|yolla)/.test(tok)) return 'kargo';
  if (/^(avrupa|almanya|hollanda|fransa|belcika|avusturya|ingiltere|yurtdis|yurt)/.test(tok)) return 'yurtdisi';
  if (/^(olcu|olcm|olcul|olcer|olcec)/.test(tok)) return 'olcu';
  if (/^(montaj|kurulum|kurul)/.test(tok) || (/^tak(il|m|a|iy|ar|ti)/.test(tok) && !/^takip/.test(tok))) return 'montaj';
  if (/^(yika|temiz|leke)/.test(tok)) return 'temizlik';
  if (/^renk|^renkl/.test(tok)) return 'renk';
  if (/^garanti/.test(tok)) return 'garanti';
  if (/^balkon/.test(tok)) return 'balkon';
  if (/^(pencere|pvc|pimapen)/.test(tok)) return 'pencere';
  if (/^(teslim|gelir|gelme|ulas|sure|kac gun)/.test(tok)) return 'teslim';
  if (/^(gunes|isik|sicak|isi|yalit|karart|blackout)/.test(tok)) return 'gunes';
  if (/^(kumas|gramaj)/.test(tok)) return 'kumas';
  if (/^(magaza|showroom|adres|konum|yer)/.test(tok)) return 'adres';
  if (/^(plise|perde)/.test(tok)) return tok.startsWith('plise') ? 'plise' : 'perde';
  return tok.length > 5 ? tok.slice(0, 5) : tok;
}
const GENERIC = new Set(['plise', 'perde']);
export function tokens(s: string): string[] {
  const out = new Set<string>();
  for (const w of normTr(s).split(' ')) {
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    out.add(canon(w));
  }
  return [...out];
}
export function similarity(a: string[], b: string[]) {
  const A = new Set(a.filter((x) => !GENERIC.has(x)));
  const B = new Set(b.filter((x) => !GENERIC.has(x)));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export type QItem = { text: string; channel: string; at: Date | string; conv?: string | null };
export type Cluster = { key: string; question: string; tokens: string[]; count30: number; count90: number; channels: Record<string, number>; samples: string[]; last_at: string };

const CH_LABEL: Record<string, string> = {
  instagram_comment: 'Instagram yorum', instagram: 'Instagram DM', facebook_comment: 'Facebook yorum', messenger: 'Messenger', facebook: 'Facebook',
  threads_comment: 'Threads', youtube_comment: 'YouTube', whatsapp: 'WhatsApp', site: 'Site sohbeti', site_chat: 'Site sohbeti', web_form: 'Site formu', email: 'E-posta',
};
export const channelLabel = (c: string) => CH_LABEL[c] ?? (/trendyol/i.test(c) ? 'Trendyol' : /hepsi/i.test(c) ? 'Hepsiburada' : /amazon/i.test(c) ? 'Amazon' : c);

/** Benzer soruları kümeler; aynı konuşmadan gelen tekrar bir kez sayılır. Fiyat soruları ve soru olmayan mesajlar atılır. */
export function clusterQuestions(items: QItem[], now = new Date()): { clusters: Cluster[]; skippedPrice: number; considered: number } {
  const t30 = now.getTime() - 30 * 864e5;
  const t90 = now.getTime() - 90 * 864e5;
  type C = { tok: string[]; members: { text: string; channel: string; at: number; conv: string }[] };
  const cs: C[] = [];
  let skippedPrice = 0, considered = 0;
  for (const it of items) {
    const at = new Date(it.at).getTime();
    if (!Number.isFinite(at) || at < t90) continue;
    if (!isQuestion(it.text)) continue;
    if (isPriceQuestion(it.text)) { skippedPrice++; continue; }
    const tok = tokens(it.text);
    if (!tok.filter((x) => !GENERIC.has(x)).length) continue;
    considered++;
    let best: C | null = null, bs = 0;
    for (const c of cs) {
      const s = similarity(tok, c.tok);
      if (s > bs) { bs = s; best = c; }
    }
    const m = { text: String(it.text).replace(/\s+/g, ' ').trim().slice(0, 300), channel: it.channel, at, conv: it.conv ?? `${it.channel}:${normTr(it.text)}:${at}` };
    if (best && bs >= 0.5) best.members.push(m);
    else cs.push({ tok, members: [m] });
  }
  const clusters: Cluster[] = cs.map((c) => {
    const seen30 = new Set<string>(), seen90 = new Set<string>();
    const channels: Record<string, number> = {};
    for (const m of c.members) {
      if (!seen90.has(m.conv)) { seen90.add(m.conv); channels[m.channel] = (channels[m.channel] ?? 0) + 1; }
      if (m.at >= t30) seen30.add(m.conv);
    }
    // Temsilci soru: en çok üyeyle örtüşen, okunaklı uzunlukta olan
    const rep = [...c.members]
      .map((m) => ({ m, s: c.members.reduce((t, o) => t + similarity(tokens(m.text), tokens(o.text)), 0) - (m.text.length > 140 ? 1 : 0) }))
      .sort((a, b) => b.s - a.s)[0].m;
    const samples = [...new Set(c.members.map((m) => m.text))].slice(0, 3);
    const key = [...c.tok].filter((x) => !GENERIC.has(x)).sort().slice(0, 4).join('-');
    return { key, question: rep.text, tokens: c.tok, count30: seen30.size, count90: seen90.size, channels, samples, last_at: new Date(Math.max(...c.members.map((m) => m.at))).toISOString() };
  });
  return { clusters, skippedPrice, considered };
}

export function rankClusters(cl: Cluster[], window: 30 | 90 = 30) {
  return [...cl].sort((a, b) => (window === 30 ? b.count30 - a.count30 || b.count90 - a.count90 : b.count90 - a.count90 || b.count30 - a.count30));
}

// ---------- Veri ----------
export async function loadQuestions(ws: string, days = 90): Promise<QItem[]> {
  const msgs = await q<any>(
    `SELECT c.channel, m.body, m.created_at at, c.id conv FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE m.workspace_id=$1 AND m.direction='in' AND m.created_at > now() - ($2 || ' days')::interval
      ORDER BY m.created_at DESC LIMIT 6000`,
    [ws, String(days)],
  );
  const site = await q<any>(
    `SELECT 'site' channel, e->>'text' body, coalesce((e->>'at')::timestamptz, s.created_at) at, s.id::text conv
       FROM chat_sessions s, jsonb_array_elements(s.messages) e
      WHERE s.workspace_id=$1 AND s.updated_at > now() - ($2 || ' days')::interval AND e->>'role'='user' AND s.conversation_id IS NULL
      LIMIT 4000`,
    [ws, String(days)],
  ).catch(() => [] as any[]);
  return [...msgs, ...site].map((r) => ({ text: String(r.body ?? ''), channel: r.channel, at: r.at, conv: String(r.conv) }));
}

export async function topQuestions(ws: string, limit = 15) {
  const { clusters, skippedPrice, considered } = clusterQuestions(await loadQuestions(ws));
  const useWindow: 30 | 90 = clusters.filter((c) => c.count30 >= 2).length >= 3 ? 30 : 90;
  const ranked = rankClusters(clusters, useWindow).filter((c) => (useWindow === 30 ? c.count30 : c.count90) >= 2);
  return { window: useWindow, skippedPrice, considered, clusters: ranked.slice(0, limit) };
}

// ---------- Kart üretimi ----------
const SYS = `Sen perakende plise perde markası için kısa video (Reels/TikTok/Shorts) içerik stratejistisin.
Görev: müşterilerin EN ÇOK SORDUĞU sorulardan, soruyu videoyla cevaplayan içerik kartları hazırla.
Kurallar: videoda fiyat yok, ön ödeme yok, kancalı (delmesiz) montaj yalnız cam balkon (PVC/pimapen pencere vidalı), uydurma iddia/garanti yok, korkuyla satış yok, selamla açılış yok, gerçek çekim (yapay zekâ ile üretilmiş reklam videosu önerme). Sorunun sahibini ifşa etme, kullanıcı adı yazma.
Yanıtı YALNIZCA JSON dizi olarak ver (her küme için bir öğe, aynı sırayla):
[{"key":"","title":"en fazla 8 kelime","box":"ekran yazısı 4-6 kelime","hooks":[{"type":"merak|sonuc|problem|beklenti_kirma|hikaye_otorite|meydan_okuma|sayi","text":"","library_id":"","puan":{"netlik":0,"duygu":0,"kirilma":0,"onem":0,"vaat":0}}],"dopamin":{"risk":"","soru":"","ters_kose":"","yeni_kanca":""},"flow":"en fazla 5 kısa adım","format":"konuşan kafa + elde ürün / önce-sonra / adım adım ...","duration_s":20,"question":"yorum sorusu","caption":"ana anahtar kelimeyle başlar, en fazla 2 emoji, 3-5 hashtag"}]`;

function fallbackCard(c: Cluster, lib: any[]) {
  const hs = pickHooks(lib, c.question, 3);
  const q0 = c.question.replace(/\?+$/, '');
  return {
    key: c.key,
    title: `Soru-cevap: ${q0}`.slice(0, 90),
    box: q0.split(' ').slice(0, 5).join(' ').toLocaleUpperCase('tr-TR'),
    hooks: hs.map((h) => ({ type: h.type, text: h.example || fillTemplate(h.template, { konu: q0 }), library_id: h.id })),
    dopamin: {
      risk: `Bunu bilmeden alırsan "${q0}" sorusu kafanda kalır.`,
      soru: `${q0}?`,
      ters_kose: 'Beklenen cevabı değil, ürün üzerinde gerçek gösterimi ver (elde ürün, yakın çekim).',
      yeni_kanca: 'Bir sonraki sık soruyu sor: "Bir de şunu soruyorsunuz…"',
    },
    flow: `1) İlk kare: el üründe, soru ekranda.\n2) Soruyu tek cümlede tekrar et.\n3) Cevabı ürün üzerinde göster.\n4) Ters köşe: beklenmeyen detayı göster.\n5) Kapanış: "Kaybetmemek için kaydet, perde alacak birine gönder."`,
    format: 'Konuşan kafa + elde ürün',
    duration_s: 20,
    question: 'Sen olsan başka ne sorardın?',
    caption: `Plise perde: ${q0}? Cevabı videoda. Sorunu yorumlara yaz 👇 #pliseperde #plisePerdeGaziantep #camBalkonPerdesi`,
  };
}

export async function generateFaqIdeas(ws: string, runId: string | null, opts: { max?: number } = {}) {
  const top = await topQuestions(ws, 20);
  if (!top.clusters.length) return { created: 0, updated: 0, clusters: 0 };
  const lib = await activeHooks(ws);
  // Aynı soru için bekleyen kart varsa yalnız sayıları güncellenir
  const existing = await q<any>(`SELECT id, faq->>'key' k FROM content_ideas WHERE workspace_id=$1 AND source='sss' AND (status='new' OR created_at > now() - interval '21 days')`, [ws]);
  const exKey = new Map(existing.map((e) => [e.k, e.id]));
  let updated = 0;
  const fresh: Cluster[] = [];
  for (const c of top.clusters) {
    const faq = { key: c.key, question: c.question, count30: c.count30, count90: c.count90, channels: c.channels, samples: c.samples, window: top.window };
    const id = exKey.get(c.key);
    if (id) { await q(`UPDATE content_ideas SET faq=$2 WHERE id=$1`, [id, faq]); updated++; }
    else if (fresh.length < (opts.max ?? 6)) fresh.push(c);
  }
  if (!fresh.length) return { created: 0, updated, clusters: top.clusters.length };

  let aiOk = aiStatus().configured && !aiStatus().mock;
  if (aiOk) { try { await assertAiAllowed(ws); aiOk = await monthlyBudgetOk(ws); } catch { aiOk = false; } }
  let raw: any[] = [];
  if (aiOk) {
    const w = await one<any>(`SELECT name FROM workspaces WHERE id=$1`, [ws]);
    const user = [
      `Marka: ${w?.name ?? ''}`,
      await hookLibraryPrompt(ws),
      'EN ÇOK SORULAN SORULAR (fiyat soruları çıkarıldı):',
      ...fresh.map((c, i) => `${i + 1}. key=${c.key} · "${c.question}" · son 30 gün ${c.count30}, 90 gün ${c.count90} kez · kanallar: ${Object.keys(c.channels).map(channelLabel).join(', ')} · önerilen kanca: ${pickHooks(lib, c.question, 1).map((h) => `[${h.id}] ${h.example || h.template}`).join('')}`),
    ].join('\n\n');
    try {
      const r = await chat(SYS, user, { maxTokens: Math.min(4000, 700 * fresh.length) });
      await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
        ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
      ]).catch(() => {});
      const s = r.text.indexOf('['), e = r.text.lastIndexOf(']');
      const arr = s >= 0 && e > s ? JSON.parse(r.text.slice(s, e + 1)) : [];
      raw = Array.isArray(arr) ? arr : [];
    } catch (e: any) {
      if (runId) await q(`UPDATE content_idea_runs SET error=$2 WHERE id=$1`, [runId, 'Yapay zekâ yanıtı okunamadı, kütüphane kalıbıyla hazırlandı: ' + String(e?.message ?? e).slice(0, 160)]).catch(() => {});
    }
  }
  const bad = /\d[\d.,]*\s*(TL|₺)|honeycomb/i;
  const cards = fresh.map((c) => {
    const ai = raw.find((x) => x?.key === c.key) ?? null;
    const base = ai && !bad.test(JSON.stringify(ai)) ? ai : fallbackCard(c, lib);
    const fb = fallbackCard(c, lib);
    const hooks: ScoredHook[] = scoreHooks(base.hooks, lib, c.question, fb.hooks.map((h: any) => h.text));
    return { c, base: { ...fb, ...base, dopamin: normDopamin(base.dopamin) ?? fb.dopamin }, topic: c.question, hooks };
  });
  await rewriteWeak(ws, cards, lib, { ai: aiOk });
  const s = (v: any, m: number) => (v == null ? null : String(v).trim().slice(0, m));
  let created = 0;
  for (const k of cards) {
    const { c, base, hooks } = k;
    const ch = Object.entries(c.channels).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${channelLabel(x)} ${n}`).join(', ');
    const faq = { key: c.key, question: c.question, count30: c.count30, count90: c.count90, channels: c.channels, samples: c.samples, window: top.window };
    await q(
      `INSERT INTO content_ideas(workspace_id,run_id,kind,source,topic,hook_a,hook_b,box_a,box_b,flow,why,evidence,format,duration_s,question,caption,score,hooks,dopamin,faq)
       VALUES ($1,$2,'sss','sss',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        ws, runId, s(base.title, 200) || s(c.question, 200), s(hooks[0]?.text, 400), s(hooks[1]?.text, 400), s(base.box, 80), null, s(base.flow, 3000),
        `Müşteriler bu soruyu son 30 günde ${c.count30}, son 90 günde ${c.count90} kez sordu. Videoyla bir kez cevaplanınca hem yorum/mesaj yükü azalır hem kaydetme tetiklenir.`,
        `Sorulma: 30 g ${c.count30} · 90 g ${c.count90} · ${ch}`, s(base.format, 120), Number.isFinite(+base.duration_s) ? Math.round(+base.duration_s) : 20,
        s(base.question, 300), s(base.caption, 2200), hooks[0]?.score ?? null, JSON.stringify(hooks), JSON.stringify(base.dopamin), JSON.stringify(faq),
      ],
    );
    await markUsed(ws, hooks);
    created++;
  }
  return { created, updated, clusters: top.clusters.length };
}

registerJob('faq_ideas', async (p: { workspaceId: string; runId?: string }) => {
  if(p.runId&&!isLegacyRun(await one(legacyRunSql,[p.workspaceId,p.runId]),p.workspaceId,p.runId))return;
  try {
    const r = await generateFaqIdeas(p.workspaceId, p.runId ?? null);
    if (p.runId) await q(`UPDATE content_idea_runs SET status='done', finished_at=now() WHERE id=$1`, [p.runId]);
    if (r.created) await q(`INSERT INTO notifications(workspace_id,kind,title,body,link) VALUES ($1,'ideas',$2,$3,'/icerik')`, [p.workspaceId, `En çok sorulan sorulardan ${r.created} içerik önerisi`, 'İçerik stüdyosunda "En çok sorulan" etiketli önerileri inceleyin.']).catch(() => {});
  } catch (e: any) {
    if (p.runId) await q(`UPDATE content_idea_runs SET status='failed', error=$2, finished_at=now() WHERE id=$1`, [p.runId, String(e?.message ?? e).slice(0, 400)]);
    else throw e;
  }
});
registerJob('faq_ideas_weekly', async () => {
  const wss = await q<any>(
    `SELECT w.id FROM workspaces w WHERE NOT coalesce(w.ai_paused,false)
        AND (EXISTS (SELECT 1 FROM messages m WHERE m.workspace_id=w.id AND m.direction='in' AND m.created_at > now() - interval '30 days')
          OR EXISTS (SELECT 1 FROM chat_sessions s WHERE s.workspace_id=w.id AND s.updated_at > now() - interval '30 days'))`,
  );
  for (const w of wss) {
    const r = await one<any>(`INSERT INTO content_idea_runs(workspace_id,note) VALUES ($1,'sss') RETURNING id`, [w.id]);
    await enqueue('faq_ideas', { workspaceId: w.id, runId: r.id }, { workspaceId: w.id, key: `faq:${r.id}`, maxAttempts: 1 });
  }
});
/** Haftada bir (tarama döngüsünden çağrılır; anahtar haftalık olduğu için tek kez kuyruğa girer). */
export const scheduleFaqIdeas = () => enqueue('faq_ideas_weekly', {}, { key: `faqw:${Math.floor(Date.now() / (7 * 864e5))}`, maxAttempts: 1 }).catch(() => {});

export async function registerFaqIdeas(app: FastifyInstance) {
  app.get('/api/ws/ideas/faq', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const run = await one<any>(`SELECT id,status,error,created_at,finished_at FROM content_idea_runs WHERE workspace_id=$1 AND note='sss' ORDER BY created_at DESC LIMIT 1`, [ctx.workspaceId]);
    const top = await topQuestions(ctx.workspaceId, 15);
    return { run, ...top, clusters: top.clusters.map((c) => ({ ...c, channel_labels: Object.fromEntries(Object.entries(c.channels).map(([k, n]) => [channelLabel(k), n])) })) };
  });
  app.post('/api/ws/ideas/faq/refresh', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const busy = await one<any>(`SELECT id FROM content_idea_runs WHERE workspace_id=$1 AND note='sss' AND status='running' AND created_at > now() - interval '6 minutes'`, [ctx.workspaceId]);
    if (busy) return { run_id: busy.id, already: true };
    const r = await one<any>(`INSERT INTO content_idea_runs(workspace_id,note) VALUES ($1,'sss') RETURNING id`, [ctx.workspaceId]);
    await enqueue('faq_ideas', { workspaceId: ctx.workspaceId, runId: r.id }, { workspaceId: ctx.workspaceId, key: `faq:${r.id}`, maxAttempts: 1 });
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'ideas.faq_refresh', targetId: r.id });
    return { run_id: r.id };
  });
}
