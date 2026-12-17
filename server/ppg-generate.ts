import { q, one, tx } from './db.js';
import { assertAiAllowed } from './aigate.js';
import { monthlyBudgetOk } from './salesbot.js';
import { chat, costUsd } from './ai/provider.js';
import { activeHooks, markUsed, scoreHooks } from './hooklib.js';
import { PPG_DIRECTOR } from './ppg-prompt.js';
import { seriesTopic } from './ppg-series.js';
import { benchmarks, keyOf, PPG_HANDLE, ppgMetricAccount, ppgName, type MetricAccount, plan, rankHooks, readDraft, targets, type Goal, type Reel } from './ppg-studio.js';

export async function studioProfile(ws: string) {
  const ppg = await ppgEnabled(ws,true);
  if (!ppg) return { ppg, accountId: null };
  // Sınır, sadece o çalışma alanındaki etkin ve aynı kullanıcı adına sahip kayıtlar için uygulanır.
  const rows = await q<MetricAccount>(
    `SELECT a.id, a.username, c.status FROM ig_accounts a
       JOIN connections c ON c.id=a.connection_id AND c.workspace_id=a.workspace_id
      WHERE a.workspace_id=$1 AND c.status='connected'
        AND lower(regexp_replace(btrim(a.username), '^@', ''))=$2 LIMIT 2`, [ws, PPG_HANDLE]);
  return { ppg, accountId: ppgMetricAccount(rows) };
}

export async function ppgEnabled(ws: string,legacyRead=false) {
  const w = await one<{ name: string }>('SELECT name FROM workspaces WHERE id=$1', [ws]);
  // Legacy routing only. A rename must not enable the generic generator for a bound workspace.
  if(ppgName(w?.name))return true;
  const installed=await one("SELECT to_regclass('public.ig_brand_binding') IS NOT NULL AS present");
  if(!installed?.present)return false;
  try{return !!await one('SELECT 1 FROM public.ig_brand_binding WHERE workspace_id=$1',[ws]);}
  catch(e:any){
    // A partial optional installation must not break the core list. Never grant generation on uncertainty.
    if(legacyRead&&['42P01','42703','42501'].includes(e?.code))return false;
    throw e;
  }
}

function unpack(text: string): unknown[] {
  const s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { const a = JSON.parse(s); return Array.isArray(a) ? a : []; }
  catch { return []; }
}

export async function generatePpg(ws: string, runId: string, goal: Goal, count: number, note?: string) {
  // A legacy queued brand job must not treat a workspace name as authorization.
  const {instagramReady}=await import('./ig-schema.js');
  const {binding}=await import('./ig-sources.js');
  if(!await instagramReady(one))throw Error('Instagram hazırlığı eksik.');
  await binding(ws);
  await assertAiAllowed(ws);
  const { ppg, accountId } = await studioProfile(ws);
  if (!ppg) throw new Error('Plise Perde Gaziantep çalışma alanı doğrulanamadı.');
  // Yalnız bu hesabın kendi videolarının metrikleri ve YZ etiketleri. Açıklama ve müşteri kayıtları alınmaz.
  const reels = accountId ? await q<Reel>(
    `SELECT a.username,m.posted_at,m.views,m.reach,m.shares,m.saved,m.skip_rate,
            m.avg_watch_time_ms / 1000.0::float8 AS avg_watch_time_s,m.ai_tags
       FROM ig_media m JOIN ig_accounts a ON a.id=m.ig_account_id AND a.workspace_id=m.workspace_id
       JOIN workspaces w ON w.id=m.workspace_id
       JOIN connections c ON c.id=a.connection_id AND c.workspace_id=m.workspace_id AND c.status='connected'
      WHERE m.workspace_id=$1 AND a.id=$2 AND lower(regexp_replace(btrim(a.username), '^@', ''))=$3
        AND m.media_product_type='REELS' AND m.posted_at >= now()-interval '90 days'
        AND m.posted_at >= coalesce(w.data_start,'-infinity'::timestamptz)
        AND m.posted_at <= now()-interval '7 days' ORDER BY m.posted_at DESC LIMIT 300`, [ws, accountId, PPG_HANDLE]) : [];
  const bench = benchmarks(reels, goal, Date.now());
  const library = await activeHooks(ws);
  const patterns = library.slice(0, 24)
    .map(h => ({ library_id: h.id, type: h.type, pattern: String(h.template ?? '').slice(0, 140) }));
  const rules = await one<{ caption_note: string }>('SELECT caption_note FROM autopost_settings WHERE workspace_id=$1', [ws]);
  const recent = await q<{topic: string; hook_a: string | null}>(
    `SELECT topic,hook_a FROM content_ideas WHERE workspace_id=$1 AND source IS DISTINCT FROM 'ppg_ig11' AND created_at > now() - interval '14 days'
      ORDER BY created_at DESC LIMIT 100`, [ws]);
  const upcoming = await q<{title: string}>(
    `SELECT title FROM content_items WHERE workspace_id=$1 AND scheduled_at > now() - interval '3 days'
      AND format <> 'reply' ORDER BY scheduled_at LIMIT 60`, [ws]);
  const excluded = [...recent.map(r => r.topic), ...upcoming.map(r => r.title.replace(/^.*?·\s*/, ''))];
  const seen = new Set(excluded.map(title => keyOf(seriesTopic(title))));
  const openings = new Set(recent.map(r => keyOf(r.hook_a || '')));
  const accepted: ReturnType<typeof plan>[] = [];
  const target = targets[goal];
  const context = {
    hedef: target.label, yon: target.tip, markaKuralı: rules?.caption_note?.slice(0, 1500),
    not: note, referanslar: bench.refs, acilisGecmeOranlari: bench.openings, tekrarEtme: excluded, kaliplar: patterns,
    turler: ['merak','sonuc','problem','beklenti_kirma','hikaye_otorite','meydan_okuma','sayi'],
  };
  // En çok üç öneri/istek. Hatalı veya eksik sonuçta yalnız eksik kısım için tek düzeltme.
  for (let left = count; left > 0; left -= 3) {
    const until = accepted.length + Math.min(3, left);
    let reason = '';
    for (let attempt = 0; attempt < 2 && accepted.length < until; attempt++) {
      await assertAiAllowed(ws);
      if (!(await monthlyBudgetOk(ws))) {
        if (!accepted.length) throw new Error('Aylık üretim bütçesi uygun değil.');
        left = 0;
        break;
      }
      const prompt = JSON.stringify({ ...context, adet: until - accepted.length,
        ayniPartideKullanildi: accepted.map(i => [i.topic, ...i.hooks.map(h => h.text)]), eskiAcilislar: recent.map(r => r.hook_a?.slice(0,90)).filter(Boolean).slice(0,30), duzelt: reason || undefined });
      const r = await chat(PPG_DIRECTOR, prompt, { maxTokens: 8500, ...(attempt ? { effort: 'low' as const } : {}) });
      await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [ws,r.provider,r.model,r.inputTokens,r.outputTokens,
        costUsd(r.inputTokens,r.outputTokens,r.isMock),r.requestId,r.isMock]);
      reason = 'Kısa ve eksiksiz JSON dizisi döndür. Tüm alanları doldur.';
      for (const raw of unpack(r.text).slice(0, 6)) {
        const d = readDraft(raw);
        if (!d) { reason = 'Sahne süreleri ve kelime sınırlarına uy. Üç ayrı türde en fazla altışar kelimelik kanca yaz. Ticari iddia kullanma.'; continue; }
        const hooks = rankHooks(scoreHooks(d.hooks, library, d.topic));
        if (hooks.length !== 3) { reason = 'Her kanca ayrı türde, en az 60 puan ve doğrudan ürüne bağlı olsun. Üçünü de yeniden yaz.'; continue; }
        if (seen.has(keyOf(d.topic)) || hooks.some(h => openings.has(keyOf(h.text)))) {
          reason = 'Konu ve ilk söz daha önce kullanılmış. Başka bir problem ve obje seç.'; continue;
        }
        const item = plan(d, hooks, goal, bench);
        seen.add(keyOf(d.topic));
        hooks.forEach(h => openings.add(keyOf(h.text)));
        accepted.push(item);
        if (accepted.length === until) break;
      }
    }
  }
  if (!accepted.length) throw new Error('Çekim ölçütlerini karşılayan öneri çıkmadı. Farklı bir konu veya nesne belirtin.');
  if (!(await ppgEnabled(ws))) throw new Error('Çalışma alanı değişti.');
  await tx(async client => {
    for (const i of accepted) {
      await client.query(
        `INSERT INTO content_ideas(workspace_id,run_id,kind,source,topic,hook_a,hook_b,box_a,flow,why,evidence,test_variable,format,duration_s,caption,score,hooks)
         VALUES ($1,$2,$3,'ppg_v1',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [ws,runId,i.kind,i.topic,i.hooks[0].text,i.hooks[1].text,i.box_a,i.flow,i.why,i.evidence,i.test_variable,
          i.format,i.duration_s,i.caption,i.score,JSON.stringify(i.hooks)]);
    }
    if (accepted.length < count) await client.query('UPDATE content_idea_runs SET error=$2 WHERE id=$1 AND workspace_id=$3',
      [runId, accepted.length + '/' + count + ' öneri kabul edildi.', ws]);
  });
  for (const i of accepted) await markUsed(ws, i.hooks);
  return accepted.length;
}
