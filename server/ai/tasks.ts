import { recordSuggestion } from '../learning.js';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { config } from '../config.js';
import { searchKnowledge } from '../knowledge.js';
import { chat, costUsd, AIUnavailableError, AIProviderError, aiStatus } from './provider.js';
import { systemPrompt, userPrompt, AgentRole, AGENTS, coordinatorPrompt, reelsPlanPrompt, CUSTOMER_FACING_FORMATS } from './agents.js';
import { growthContext, HOOK_TYPES } from '../growth.js';
import { enqueue } from '../jobs.js';
import { computeReport } from '../reports.js';
import { NonRetryableError } from '../jobs.js';
import { getProductName } from '../settings.js';
import { REPLY_MAX_TOKENS } from './brevity.js';

const OutputSchema = z.object({
  title: z.string().min(1).max(300),
  body: z.string().min(1).max(20000),
  cta: z.string().max(300).optional().default(''),
  citations: z.array(z.object({ ref: z.string(), why: z.string().optional().default('') })).default([]),
  missing_info: z.array(z.string()).default([]),
  knowledge_suggestions: z.array(z.string()).default([]),
  followup: z.object({ title: z.string().min(2).max(200), due_in_days: z.number().min(0).max(60) }).nullable().optional(),
  recommendations: z
    .array(z.object({ finding: z.string(), basis: z.string(), expected_impact: z.string(), uncertainty: z.string(), action: z.string() }))
    .max(10)
    .optional(),
});

const PlanSchema = z.object({
  summary: z.string().max(500).default(''),
  steps: z
    .array(z.object({ agent_role: z.string(), format: z.string(), goal: z.string().min(3).max(1000), planned_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }))
    .min(1)
    .max(4),
});

export class QuotaError extends Error {
  code = 'QUOTA';
  constructor(message: string, public concurrency = false) {
    super(message);
  }
}

/**
 * Çalışma alanı satırını kilitleyerek eşzamanlı görev ve aylık kota kontrolü yapar.
 * Aynı anda gelen istekler sıraya girer; sınır aşılamaz.
 */
export async function reserveTaskSlot(taskId: string, workspaceId: string) {
  return tx(async (c) => {
    const ws = (await c.query('SELECT * FROM workspaces WHERE id=$1 FOR UPDATE', [workspaceId])).rows[0];
    if (ws.ai_paused) throw new QuotaError('Bu çalışma alanında yapay zekâ duraklatıldı.');
    const running = Number((await c.query(`SELECT count(*) n FROM tasks WHERE workspace_id=$1 AND status='running'`, [workspaceId])).rows[0].n);
    if (running >= ws.max_concurrent_tasks) throw new QuotaError(`Eşzamanlı görev sınırı (${ws.max_concurrent_tasks}) dolu. Görev sırada bekliyor.`, true);
    const used = (
      await c.query(
        `SELECT coalesce(sum(input_tokens+output_tokens),0) tok, coalesce(sum(cost_usd),0) cost FROM usage_events
          WHERE workspace_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2`,
        [workspaceId, ws.timezone],
      )
    ).rows[0];
    // Çalışan görevler için en kötü durum rezervi
    const reserve = (running + 1) * (config.ai.maxOutputTokens + 6000);
    if (Number(used.tok) + reserve > ws.monthly_token_limit) throw new QuotaError('Aylık yapay zekâ token kotası doldu.');
    if (Number(used.cost) >= Number(ws.monthly_cost_limit_usd)) throw new QuotaError('Aylık maliyet tavanına ulaşıldı.');
    const upd = await c.query(`UPDATE tasks SET status='running', stage='Kaynaklar aranıyor', started_at=now() WHERE id=$1 AND status='queued' RETURNING id`, [taskId]);
    return upd.rowCount === 1;
  });
}

/**
 * Sunucu yeniden başlarsa (dağıtım, çökme) yarıda kalan görev "running" olarak takılı kalır ve
 * eşzamanlı görev kotasını boşuna doldurur. 15 dakikadan uzun süren görevler sıraya geri alınır;
 * aynı görev 2 kez kurtarıldıysa hata olarak kapatılır (sonsuz döngü olmasın).
 */
export async function reapStaleTasks() {
  const failed = await q<any>(
    `UPDATE tasks SET status='failed', stage='Hata', error='Görev iki kez yarıda kaldı (sunucu yeniden başladı). Lütfen tekrar deneyin.', finished_at=now()
      WHERE status='running' AND started_at < now() - interval '15 minutes' AND coalesce((input->>'_reaped')::int,0) >= 2 RETURNING id`,
  );
  const rows = await q<any>(
    `UPDATE tasks SET status='queued', stage='Sunucu yeniden başladı, tekrar deneniyor',
        input = coalesce(input,'{}'::jsonb) || jsonb_build_object('_reaped', coalesce((input->>'_reaped')::int,0) + 1)
      WHERE status='running' AND started_at < now() - interval '15 minutes' RETURNING id, workspace_id`,
  );
  for (const t of rows) await enqueue('run_task', { taskId: t.id }, { workspaceId: t.workspace_id, key: `task:${t.id}:reap:${Date.now()}`, maxAttempts: 8 });
  return { requeued: rows.length, failed: failed.length };
}

export async function runTask(taskId: string) {
  const task = await one<any>('SELECT * FROM tasks WHERE id=$1', [taskId]);
  if (!task || task.status !== 'queued') return; // iptal edilmiş/çalışmış: tekrar etme
  const st = aiStatus();
  if (!st.configured) {
    await q(`UPDATE tasks SET status='blocked', stage='Yapay zekâ bağlantısı yok', error=$2, finished_at=now() WHERE id=$1`, [
      taskId,
      'Yapay zekâ sağlayıcısı bağlı değil. Yönetici sunucuda ANTHROPIC_API_KEY veya OPENAI_API_KEY tanımlamalı.',
    ]);
    throw new NonRetryableError('AI not configured');
  }
  try {
    if (!(await reserveTaskSlot(taskId, task.workspace_id))) return;
  } catch (e: any) {
    if (e instanceof QuotaError && e.concurrency) {
      await q(`UPDATE tasks SET stage=$2 WHERE id=$1`, [taskId, e.message]);
      throw e; // kuyruk daha sonra yeniden dener
    }
    if (e instanceof QuotaError) {
      await q(`UPDATE tasks SET status='blocked', stage='Sınır', error=$2, finished_at=now() WHERE id=$1`, [taskId, e.message]);
      throw new NonRetryableError(e.message);
    }
    throw e;
  }

  const t0 = Date.now();
  const brand = await one<any>('SELECT * FROM workspaces WHERE id=$1', [task.workspace_id]);
  const facts = await q<any>(
    `SELECT label,value,unit,valid_until FROM verified_facts WHERE workspace_id=$1 AND (valid_until IS NULL OR valid_until>=current_date) ORDER BY category,label`,
    [task.workspace_id],
  );
  const chunks = await searchKnowledge(task.workspace_id, `${task.goal} ${task.input?.topic ?? ''}`);
  const sources = chunks.map((c) => ({ ref: c.ref, chunk_id: c.chunk_id, source_id: c.source_id, title: c.source_title, section: c.section, version: c.version, excerpt: c.content.slice(0, 280) }));
  await q(`UPDATE tasks SET sources_used=$2, stage='Taslak yazılıyor' WHERE id=$1`, [taskId, JSON.stringify(sources)]);

  if (task.agent_role === 'coordinator') return runCoordinator(task, brand, t0);
  if (task.deal_id) {
    const d = await one<any>(
      `SELECT d.title, d.category, d.estimated_value, d.currency, s.name stage, c.name contact_name, c.city,
              (SELECT string_agg(a.body, ' | ' ORDER BY a.created_at DESC) FROM (SELECT body, created_at FROM deal_activities WHERE deal_id=d.id ORDER BY created_at DESC LIMIT 5) a) notes
         FROM deals d JOIN deal_stages s ON s.id=d.stage_id LEFT JOIN contacts c ON c.id=d.contact_id WHERE d.id=$1 AND d.workspace_id=$2`,
      [task.deal_id, task.workspace_id],
    );
    if (d) task.input.deal_context = `Fırsat: ${d.title}; aşama: ${d.stage}; kategori: ${d.category ?? '-'}; kişi: ${d.contact_name ?? '-'} (${d.city ?? '-'}); tahmini değer: ${d.estimated_value ?? '-'} ${d.currency}; son notlar: ${d.notes ?? '-'}`;
  }
  // Instagram verisini ilgili uzmanlara ver: Reels planı, rakip raporu, reklam metni, içerik fikirleri
  if (task.input.format === 'reels_plan' || task.input.format === 'competitor_report' || ['ads_specialist', 'content_manager', 'strategist', 'brand_manager', 'ceo'].includes(task.agent_role))
    task.input.growth_data = await growthContext(task.workspace_id);
  if (task.input.format === 'reels_plan') return runReelsPlan(task, brand, facts, chunks, sources, t0);
  if ((task.agent_role === 'analyst' && task.input.format !== 'competitor_report') || (task.agent_role === 'brand_manager' && task.input.format === 'report_summary') || ['rnd_specialist', 'ceo', 'cfo', 'production_manager', 'marketplace_manager', 'google_ads_specialist', 'accountant'].includes(task.agent_role)) task.input.report_data = JSON.stringify(await computeReport(task.workspace_id, 30));
  const sys = systemPrompt({ productName: await getProductName(), role: task.agent_role as AgentRole, brand, facts, format: task.input.format });
  const usr = userPrompt(task.goal, task.input, chunks);

  let parsed: z.infer<typeof OutputSchema> | null = null;
  let lastErr = '';
  let steps = 0;
  let inTok = 0, outTok = 0, cost = 0;
  let provider = '', model = '';
  // Adım sınırı: geçersiz JSON'da en fazla maxTaskSteps deneme; sonsuz döngü yok.
  while (!parsed && steps < Math.min(2, config.ai.maxTaskSteps)) {
    steps++;
    const cur = await one<any>('SELECT status FROM tasks WHERE id=$1', [taskId]);
    if (cur?.status === 'cancelled') return;
    let r;
    try {
      r = await chat(sys, steps === 1 ? usr : usr + `\n\nÖNCEKİ CEVABIN GEÇERSİZDİ (${lastErr}). Yalnızca istenen JSON nesnesini döndür.`, { maxTokens: steps === 1 ? (CUSTOMER_FACING_FORMATS.has(task.input.format) ? REPLY_MAX_TOKENS : undefined) : Math.round(config.ai.maxOutputTokens * 1.5) });
    } catch (e: any) {
      const msg = e instanceof AIUnavailableError || e instanceof AIProviderError ? e.message : 'Beklenmeyen yapay zekâ hatası';
      await q(`UPDATE tasks SET status=$3, stage='Hata', error=$2, finished_at=now(), steps=$4 WHERE id=$1`, [taskId, msg, e?.retryable ? 'queued' : 'failed', steps]);
      if (e?.retryable) throw e; // kuyruk geri çekilmeli yeniden dener
      throw new NonRetryableError(msg);
    }
    provider = r.provider; model = r.model;
    inTok += r.inputTokens; outTok += r.outputTokens;
    const c = costUsd(r.inputTokens, r.outputTokens, r.isMock);
    cost += c;
    await q(
      `INSERT INTO usage_events(workspace_id,user_id,task_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [task.workspace_id, task.created_by, taskId, r.provider, r.model, r.inputTokens, r.outputTokens, c, r.requestId, r.isMock],
    );
    if (r.truncated) {
      lastErr = 'cevap uzunluk sınırında kesildi; metni ve varyasyonları kısalt, JSON tamamlanmış olsun';
      continue;
    }
    try {
      const jsonText = r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1);
      parsed = OutputSchema.parse(JSON.parse(jsonText));
    } catch (e: any) {
      lastErr = e.message?.slice(0, 200) ?? 'parse';
    }
  }

  if (!parsed) {
    await q(`UPDATE tasks SET status='failed', stage='Hata', error=$2, finished_at=now(), steps=$3, input_tokens=$4, output_tokens=$5, cost_usd=$6, provider=$7, model=$8 WHERE id=$1`, [
      taskId, 'Yapay zekâ geçerli bir çıktı üretemedi. Tekrar deneyebilirsiniz.', steps, inTok, outTok, cost, provider, model,
    ]);
    throw new NonRetryableError('invalid output');
  }

  // Yalnızca gerçekten verilen kaynaklara yapılan atıfları kabul et
  const valid = new Map(sources.map((s) => [s.ref, s]));
  const citations = parsed.citations.filter((c) => valid.has(c.ref)).map((c) => ({ ...valid.get(c.ref)!, why: c.why }));
  const dropped = parsed.citations.filter((c) => !valid.has(c.ref)).map((c) => c.ref);

  await tx(async (c) => {
    const cur = (await c.query('SELECT status FROM tasks WHERE id=$1 FOR UPDATE', [taskId])).rows[0];
    if (cur.status === 'cancelled') return;
    const item = (
      await c.query(
        `INSERT INTO content_items(workspace_id,title,format,channel,goal,cta,body,citations,task_id,created_by,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft') RETURNING id`,
        [task.workspace_id, parsed!.title, task.input.format, task.input.channel ?? null, task.goal, parsed!.cta, parsed!.body, JSON.stringify(citations), taskId, task.created_by],
      )
    ).rows[0];
    await c.query(`INSERT INTO content_versions(workspace_id,content_item_id,version,title,body,edited_by) VALUES ($1,$2,1,$3,$4,NULL)`, [task.workspace_id, item.id, parsed!.title, parsed!.body]);
    if (task.input.planned_for) await c.query(`UPDATE content_items SET scheduled_at=$2 WHERE id=$1`, [item.id, task.input.planned_for + 'T09:00:00+03:00']);
    if (task.agent_role === 'sales_assistant' && task.deal_id && parsed!.followup) {
      await c.query(
        `INSERT INTO followups(workspace_id,deal_id,contact_id,title,due_at,created_by_kind) SELECT $1,d.id,d.contact_id,$3, now() + ($4 || ' days')::interval,'ai' FROM deals d WHERE d.id=$2 AND d.workspace_id=$1`,
        [task.workspace_id, task.deal_id, parsed!.followup.title, String(parsed!.followup.due_in_days)],
      );
      await c.query(`INSERT INTO deal_activities(workspace_id,deal_id,kind,body,meta) VALUES ($1,$2,'ai',$3,$4)`, [task.workspace_id, task.deal_id, `Satış asistanı takip taslağı ve takip görevi oluşturdu: ${parsed!.followup.title}`, JSON.stringify({ task_id: taskId, content_id: item.id })]);
    }
    if (task.input.conversation_id) {
      await c.query(
        `INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,citations) SELECT $1,id,'out',$3,'draft',$4 FROM conversations WHERE id=$2 AND workspace_id=$1 AND NOT (channel='whatsapp' AND coalesce(external_thread_id,'') LIKE 'wah:%')`, // yalnız oku WhatsApp: taslak yok
        // Müşteriye gidecek taslakta kaynak etiketleri ([K1], [K2K3]) görünmez; kaynaklar citations alanında kalır
        [task.workspace_id, task.input.conversation_id, String(parsed!.body).replace(/\s*\[(?:K\d+)+(?:[,\s]*K\d+)*\]/g, '').trim(), JSON.stringify(citations)],
      );
    }
    // Konuşmadan/çıktıdan gelen bilgi önerileri kesin bilgi olmaz; onaya düşer.
    // Kritik olmayan öneri sahibine sorulmaz; kritik konu tek soru olarak gider (bkz. learning.ts)
    for (const s of parsed!.knowledge_suggestions.slice(0, 2)) await recordSuggestion(c, task.workspace_id, item.id, s, taskId, task.created_by);
    await c.query(
      `UPDATE tasks SET status='succeeded', stage='Tamamlandı', output=$2, content_item_id=$3, steps=$4, input_tokens=$5, output_tokens=$6, cost_usd=$7,
              provider=$8, model=$9, finished_at=now() WHERE id=$1`,
      [taskId, JSON.stringify({ ...parsed, citations, dropped_citations: dropped, duration_ms: Date.now() - t0 }), item.id, steps, inTok, outTok, cost, provider, model],
    );
  });
}


async function runCoordinator(task: any, brand: any, t0: number) {
  const r0 = await chatMetered(task, coordinatorPrompt(await getProductName(), brand), `TALEP: ${task.goal}`);
  if (!r0) return;
  let plan: z.infer<typeof PlanSchema>;
  try {
    const txt = r0.text.slice(r0.text.indexOf('{'), r0.text.lastIndexOf('}') + 1);
    plan = PlanSchema.parse(JSON.parse(txt));
  } catch (e: any) {
    await q(`UPDATE tasks SET status='failed', stage='Hata', error='Koordinatör geçerli bir plan üretemedi. Talebi daha açık yazıp tekrar deneyin.', finished_at=now() WHERE id=$1`, [task.id]);
    throw new NonRetryableError('bad plan');
  }
  // Plan adımlarını doğrula: yalnızca etkin rol + rolün formatı
  const steps = plan.steps.filter((s) => {
    const a = (AGENTS as any)[s.agent_role];
    return a && a.phase <= 2 && a.formats.includes(s.format) && s.agent_role !== 'customer_rep';
  });
  const dropped = plan.steps.length - steps.length;
  const children: string[] = [];
  for (const s of steps) {
    const input = { agent_role: s.agent_role, format: s.format, goal: s.goal, planned_for: s.planned_for ?? undefined };
    const ch = await one<{ id: string }>(`INSERT INTO tasks(workspace_id,created_by,agent_role,goal,input,stage,parent_id) VALUES ($1,$2,$3,$4,$5,'Sırada',$6) RETURNING id`, [
      task.workspace_id, task.created_by, s.agent_role, s.goal, JSON.stringify(input), task.id,
    ]);
    children.push(ch!.id);
    await enqueue('run_task', { taskId: ch!.id }, { workspaceId: task.workspace_id, key: `task:${ch!.id}:0`, maxAttempts: 8 });
  }
  await q(`UPDATE tasks SET status='succeeded', stage='Plan oluşturuldu', output=$2, steps=1, finished_at=now() WHERE id=$1`, [
    task.id, JSON.stringify({ title: 'Görev planı', body: plan.summary, steps, dropped_steps: dropped, children, duration_ms: Date.now() - t0 }),
  ]);
}

const ReelsPlanSchema = z.object({
  summary: z.string().max(1500).default(''),
  reels: z
    .array(
      z.object({
        title: z.string().min(2).max(200),
        day_offset: z.coerce.number().int().min(0).max(6).catch(0),
        duration_s: z.coerce.number().min(3).max(90).catch(20),
        hook_type: z.string().max(40).catch('diger'),
        hook_spoken: z.string().min(2).max(300),
        on_screen_text: z.string().max(200).default(''),
        shots: z.array(z.string().max(300)).max(12).default([]),
        script: z.string().min(2).max(3000),
        caption: z.string().max(2200).default(''),
        hashtags: z.array(z.string().max(60)).max(15).default([]),
        cta: z.string().max(200).default(''),
        variable: z.string().max(200).default(''),
        hypothesis: z.string().min(3).max(600),
        metric: z.enum(['views_ratio', 'share_rate', 'save_rate', 'interactions_rate', 'avg_watch_time']).catch('views_ratio'),
        target: z.coerce.number().positive().catch(1.3),
        based_on: z.string().max(500).default('belirtilmedi'),
      }),
    )
    .min(1)
    .max(14),
  citations: z.array(z.object({ ref: z.string(), why: z.string().optional().default('') })).default([]),
  missing_info: z.array(z.string()).default([]),
});

/** Haftalık Reels planı: her Reel bir içerik taslağı + ölçülebilir deney kaydı olur. */
async function runReelsPlan(task: any, brand: any, facts: any[], chunks: any[], sources: any[], t0: number) {
  const count = Math.min(14, Math.max(1, Number(task.input.count ?? 5)));
  const start = task.input.start_date && /^\d{4}-\d{2}-\d{2}$/.test(task.input.start_date) ? task.input.start_date : new Date(Date.now() + 27 * 3600 * 1000).toISOString().slice(0, 10);
  const hookLibrary = await import('../hooklib.js').then((m) => m.hookLibraryPrompt(task.workspace_id)).catch(() => '');
  const sys = reelsPlanPrompt({ productName: await getProductName(), brand, facts, count, startDate: start, hookLibrary });
  const usr = userPrompt(task.goal, task.input, chunks);
  let plan: z.infer<typeof ReelsPlanSchema> | null = null;
  let err = '';
  for (let i = 0; i < 2 && !plan; i++) {
    const r = await chatMetered(task, sys, i === 0 ? usr : usr + `\n\nÖNCEKİ CEVABIN GEÇERSİZDİ (${err}). Yalnızca istenen JSON nesnesini döndür; her Reel'i kısa tut.`, Math.max(config.ai.maxOutputTokens, 4000 + count * 1500));
    if (r.truncated) {
      err = 'cevap uzunluk sınırında kesildi; senaryoları kısalt';
      continue;
    }
    try {
      plan = ReelsPlanSchema.parse(JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)));
    } catch (e: any) {
      err = String(e.message ?? 'parse').slice(0, 200);
    }
  }
  if (!plan) {
    await q(`UPDATE tasks SET status='failed', stage='Hata', error='Yapay zekâ geçerli bir Reels planı üretemedi. Tekrar deneyin.', finished_at=now() WHERE id=$1`, [task.id]);
    throw new NonRetryableError('bad reels plan');
  }
  const valid = new Map(sources.map((s: any) => [s.ref, s]));
  const citations = plan.citations.filter((c) => valid.has(c.ref)).map((c) => ({ ...valid.get(c.ref)!, why: c.why }));
  const items: string[] = [];
  await tx(async (c) => {
    const cur = (await c.query('SELECT status FROM tasks WHERE id=$1 FOR UPDATE', [task.id])).rows[0];
    if (cur.status === 'cancelled') return;
    for (const r of plan!.reels.slice(0, count)) {
      const hook = (HOOK_TYPES as readonly string[]).includes(r.hook_type) ? r.hook_type : 'diger';
      const body = [
        `KANCA (0-2 sn, ${hook}): ${r.hook_spoken}`,
        r.on_screen_text ? `EKRAN YAZISI: ${r.on_screen_text}` : '',
        `SÜRE: ~${Math.round(r.duration_s)} sn`,
        r.shots.length ? `ÇEKİM PLANI:\n${r.shots.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
        `SENARYO:\n${r.script}`,
        `AÇIKLAMA:\n${r.caption}${r.hashtags.length ? '\n\n' + r.hashtags.map((h) => (h.startsWith('#') ? h : '#' + h)).join(' ') : ''}`,
        `CTA: ${r.cta}`,
        `DENEY: ${r.hypothesis} (değişken: ${r.variable || '-'}; ölçüt: ${r.metric} ≥ ${r.target})`,
        `DAYANAK: ${r.based_on}`,
      ].filter(Boolean).join('\n\n');
      const when = new Date(new Date(start + 'T19:00:00+03:00').getTime() + r.day_offset * 86400000).toISOString();
      const it = (
        await c.query(
          `INSERT INTO content_items(workspace_id,title,format,channel,goal,cta,body,citations,task_id,created_by,status,scheduled_at) VALUES ($1,$2,'reels_script','instagram',$3,$4,$5,$6,$7,$8,'draft',$9) RETURNING id`,
          [task.workspace_id, r.title, task.goal, r.cta, body, JSON.stringify(citations), task.id, task.created_by, when],
        )
      ).rows[0];
      await c.query(`INSERT INTO content_versions(workspace_id,content_item_id,version,title,body,edited_by) VALUES ($1,$2,1,$3,$4,NULL)`, [task.workspace_id, it.id, r.title, body]);
      await c.query(`INSERT INTO experiments(workspace_id,title,hypothesis,variable,metric,target,content_item_ids,source_task_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
        task.workspace_id, r.title, r.hypothesis, r.variable || hook, r.metric, r.target, [it.id], task.id,
      ]);
      items.push(it.id);
    }
    await c.query(`UPDATE tasks SET status='succeeded', stage='Tamamlandı', output=$2, content_item_id=$3, steps=1, finished_at=now() WHERE id=$1`, [
      task.id,
      JSON.stringify({ title: `Haftalık Reels planı (${items.length})`, body: plan!.summary, cta: '', citations, missing_info: plan!.missing_info, content_item_ids: items, duration_ms: Date.now() - t0 }),
      items[0] ?? null,
    ]);
  });
}

/** Tek model çağrısı + kullanım kaydı; hata durumunu görev kaydına yazar. */
async function chatMetered(task: any, sys: string, usr: string, maxTokens?: number) {
  try {
    const r = await chat(sys, usr, { maxTokens });
    const c = costUsd(r.inputTokens, r.outputTokens, r.isMock);
    await q(
      `INSERT INTO usage_events(workspace_id,user_id,task_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [task.workspace_id, task.created_by, task.id, r.provider, r.model, r.inputTokens, r.outputTokens, c, r.requestId, r.isMock],
    );
    await q(`UPDATE tasks SET input_tokens=input_tokens+$2, output_tokens=output_tokens+$3, cost_usd=cost_usd+$4, provider=$5, model=$6 WHERE id=$1`, [task.id, r.inputTokens, r.outputTokens, c, r.provider, r.model]);
    return r;
  } catch (e: any) {
    const msg = e instanceof AIUnavailableError || e instanceof AIProviderError ? e.message : 'Beklenmeyen yapay zekâ hatası';
    await q(`UPDATE tasks SET status=$3, stage='Hata', error=$2, finished_at=now() WHERE id=$1`, [task.id, msg, e?.retryable ? 'queued' : 'failed']);
    if (e?.retryable) throw e;
    throw new NonRetryableError(msg);
  }
}
