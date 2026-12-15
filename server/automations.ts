// Otomasyon motoru: tetikleyici → koşul → işlem. Günlük limit, deneme çalıştırması, tek noktadan durdurma.
import { z } from 'zod';
import { q, one, tx } from './db.js';
import { enqueue, registerJob } from './jobs.js';
import { reapStaleTasks } from './ai/tasks.js';

export const TRIGGERS = {
  'lead.created': 'Yeni talep geldi (web formu / manuel)',
  'conversation.unanswered': 'Görüşme yanıtsız kaldı',
  'content.approved': 'İçerik onaylandı',
  'deal.stage_changed': 'Fırsat aşaması değişti',
} as const;

export const ACTIONS = {
  create_deal: 'Satış fırsatı oluştur (ilk aşamada)',
  create_followup: 'Takip görevi aç',
  schedule_content: 'İçeriği planlanan tarihe al',
  notify: 'Bildirim oluştur',
  handoff: 'İnsana devret (görüşmeyi işaretle)',
} as const;

const Cond = z.object({ field: z.string().max(60), op: z.enum(['eq', 'neq', 'contains', 'gte', 'lte', 'exists']), value: z.any().optional() });
const Act = z.object({ type: z.enum(Object.keys(ACTIONS) as [keyof typeof ACTIONS]), params: z.record(z.string(), z.any()).default({}) });
export const AutomationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  trigger: z.enum(Object.keys(TRIGGERS) as [keyof typeof TRIGGERS]),
  conditions: z.array(Cond).max(10).default([]),
  actions: z.array(Act).min(1).max(5),
  daily_limit: z.number().int().min(1).max(1000).default(50),
});

function get(obj: any, path: string) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
export function evalConditions(conds: z.infer<typeof Cond>[], payload: any) {
  return conds.every((c) => {
    const v = get(payload, c.field);
    switch (c.op) {
      case 'eq': return String(v) === String(c.value);
      case 'neq': return String(v) !== String(c.value);
      case 'contains': return String(v ?? '').toLocaleLowerCase('tr').includes(String(c.value ?? '').toLocaleLowerCase('tr'));
      case 'gte': return Number(v) >= Number(c.value);
      case 'lte': return Number(v) <= Number(c.value);
      case 'exists': return v != null && v !== '';
    }
  });
}

/** Olay yayınla: eşleşen etkin otomasyonlar için kalıcı iş kuyruğuna (tekil anahtarla) iş ekler. */
export async function emit(workspaceId: string, trigger: keyof typeof TRIGGERS, eventKey: string, payload: any) {
  const autos = await q<{ id: string }>(`SELECT id FROM automations WHERE workspace_id=$1 AND trigger=$2 AND is_enabled`, [workspaceId, trigger]);
  for (const a of autos) await enqueue('automation', { automationId: a.id, eventKey, payload }, { workspaceId, key: `auto:${a.id}:${eventKey}` });
}

async function execAction(workspaceId: string, act: z.infer<typeof Act>, payload: any, dry: boolean) {
  const p = act.params ?? {};
  switch (act.type) {
    case 'create_deal': {
      if (!payload.contact_id) return { skipped: 'Olayda kişi yok' };
      const stage = await one<any>(
        `SELECT s.id, s.pipeline_id FROM deal_stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.workspace_id=$1 ${p.pipeline_id ? 'AND p.id=$2' : ''} ORDER BY p.created_at, s.position LIMIT 1`,
        p.pipeline_id ? [workspaceId, p.pipeline_id] : [workspaceId],
      );
      if (!stage) return { skipped: 'Satış hattı tanımlı değil' };
      if (dry) return { would: `"${payload.contact_name ?? 'kişi'}" için fırsat açılacak` };
      const d = await one<any>(
        `INSERT INTO deals(workspace_id,pipeline_id,stage_id,contact_id,title,category,source,utm) VALUES ($1,$2,$3,$4,$5,$6,'automation',$7) RETURNING id`,
        [workspaceId, stage.pipeline_id, stage.id, payload.contact_id, `${payload.contact_name ?? 'Yeni talep'} — ${payload.category ?? 'talep'}`, payload.category ?? null, JSON.stringify(payload.utm ?? {})],
      );
      return { deal_id: d.id };
    }
    case 'create_followup': {
      const hours = Number(p.due_in_hours ?? 24);
      const title = String(p.title ?? 'Takip et').slice(0, 200);
      if (dry) return { would: `"${title}" takip görevi ${hours} saat sonrasına açılacak` };
      const f = await one<any>(
        `INSERT INTO followups(workspace_id,deal_id,contact_id,conversation_id,title,due_at,created_by_kind) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval,'automation') RETURNING id`,
        [workspaceId, payload.deal_id ?? null, payload.contact_id ?? null, payload.conversation_id ?? null, title, String(hours)],
      );
      return { followup_id: f.id };
    }
    case 'schedule_content': {
      if (!payload.content_id || !payload.scheduled_at) return { skipped: 'İçerikte planlanan tarih yok' };
      if (dry) return { would: `İçerik ${payload.scheduled_at} tarihine planlanacak` };
      await q(`UPDATE content_items SET status='scheduled', updated_at=now() WHERE id=$1 AND workspace_id=$2 AND status='approved'`, [payload.content_id, workspaceId]);
      return { scheduled: payload.content_id };
    }
    case 'notify': {
      const title = String(p.title ?? 'Otomasyon bildirimi').slice(0, 200);
      if (dry) return { would: `Bildirim: ${title}` };
      await q(`INSERT INTO notifications(workspace_id,kind,title,body) VALUES ($1,'automation',$2,$3)`, [workspaceId, title, JSON.stringify(payload).slice(0, 500)]);
      return { notified: true };
    }
    case 'handoff': {
      if (!payload.conversation_id) return { skipped: 'Görüşme yok' };
      if (dry) return { would: 'Görüşme insana devredilecek' };
      await q(`UPDATE conversations SET needs_human=true WHERE id=$1 AND workspace_id=$2`, [payload.conversation_id, workspaceId]);
      return { handoff: true };
    }
  }
}

export async function runAutomation(automationId: string, eventKey: string, payload: any, dry = false) {
  const a = await one<any>(`SELECT a.*, w.automations_paused FROM automations a JOIN workspaces w ON w.id=a.workspace_id WHERE a.id=$1`, [automationId]);
  if (!a) return { status: 'skipped', detail: { reason: 'Otomasyon silinmiş' } };
  const record = async (status: string, detail: any) => {
    await q(
      `INSERT INTO automation_runs(workspace_id,automation_id,event_key,dry_run,status,detail) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [a.workspace_id, a.id, dry ? `${eventKey}:dry:${Date.now()}` : eventKey, dry, status, JSON.stringify(detail)],
    );
    return { status, detail };
  };
  if (!dry) {
    if (a.automations_paused) return record('skipped', { reason: 'Tüm otomasyonlar durduruldu' });
    if (!a.is_enabled) return record('skipped', { reason: 'Otomasyon kapalı' });
    const done = await one<any>(`SELECT 1 FROM automation_runs WHERE automation_id=$1 AND event_key=$2 AND NOT dry_run`, [a.id, eventKey]);
    if (done) return { status: 'duplicate', detail: {} };
    const today = await one<{ n: number }>(
      `SELECT count(*)::int n FROM automation_runs WHERE automation_id=$1 AND NOT dry_run AND status='success' AND created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'`,
      [a.id],
    );
    if (today!.n >= a.daily_limit) return record('limit', { reason: `Günlük limit (${a.daily_limit}) doldu` });
  }
  if (!evalConditions(a.conditions, payload)) return record('skipped', { reason: 'Koşullar sağlanmadı' });
  const results: any[] = [];
  try {
    for (const act of a.actions) {
      const r = await execAction(a.workspace_id, act, payload, dry);
      results.push({ action: act.type, ...r });
      if ((r as any)?.deal_id) payload = { ...payload, deal_id: (r as any).deal_id };
    }
    return record('success', { results });
  } catch (e: any) {
    return record('failed', { results, error: String(e.message ?? e).slice(0, 300) });
  }
}

registerJob('automation', async (p) => {
  await runAutomation(p.automationId, p.eventKey, p.payload);
});

/** Periyodik tarama: yanıtsız görüşmeler ve zamanı gelen planlı içerikler */
registerJob('scan', async () => {
  const convs = await q<any>(
    `SELECT id, workspace_id, contact_id, last_inbound_at, extract(epoch from now()-last_inbound_at)/3600 AS hours_waiting, channel
       FROM conversations c WHERE status<>'closed' AND last_inbound_at < now() - interval '1 hour'
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.direction='out' AND m.delivery_status<>'draft' AND m.created_at > c.last_inbound_at)`,
  );
  for (const c of convs)
    await emit(c.workspace_id, 'conversation.unanswered', `conv:${c.id}:${c.last_inbound_at}`, { conversation_id: c.id, contact_id: c.contact_id, hours_waiting: Math.floor(c.hours_waiting), channel: c.channel });
  // Zamanı gelen planlı içerik: yayın bağlantısı yoksa paylaşım hatırlatması üret (sahte "yayımlandı" yok)
  const due = await q<any>(`SELECT id, workspace_id, title, scheduled_at FROM content_items ci WHERE status='scheduled' AND scheduled_at <= now() AND NOT EXISTS (SELECT 1 FROM ig_publish_jobs j WHERE j.content_item_id=ci.id)`);
  for (const d of due)
    await q(
      `INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'content_due',$2,$3,$4,$5) ON CONFLICT (workspace_id,dedupe_key) DO NOTHING`,
      [d.workspace_id, `Paylaşım zamanı: ${d.title}`, 'Bu kanal için yayın bağlantısı yok; içeriği manuel paylaşıp "manuel paylaştım" olarak işaretleyin.', `/icerik/${d.id}`, `due:${d.id}:${d.scheduled_at}`],
    );
});

let scanTimer: NodeJS.Timeout | null = null;
export function startScanner(ms = 5 * 60 * 1000) {
  const tick = async () => {
    const slot = Math.floor(Date.now() / ms);
    await enqueue('scan', {}, { key: `scan:${slot}`, maxAttempts: 1 }).catch(() => {});
    // Instagram günlük senkronu (İstanbul saatiyle gün başına bir kez)
    const day = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    await enqueue('ig_daily', {}, { key: `ig_daily:${day}`, maxAttempts: 2 }).catch(() => {});
    await enqueue('ext_daily', {}, { key: `ext_daily:${day}`, maxAttempts: 2 }).catch(() => {});
    // Trend radarı: süresi gelen çalışma alanlarında tarama (saatte bir kontrol)
    const hour = Math.floor(Date.now() / 3600000);
    await enqueue('trend_schedule', {}, { key: `trend_schedule:${hour}`, maxAttempts: 1 }).catch(() => {});
    // Departman rutinleri (saatte bir kontrol; zamanı gelen rutin görev olarak başlar)
    await enqueue('dept_tick', {}, { key: `dept_tick:${hour}`, maxAttempts: 1 }).catch(() => {});
    await import('./karne.js').then((k) => k.scheduleHookScore()).catch(() => {});
    await import('./qamemory.js').then((m) => m.scheduleQaMemory()).catch(() => {});
    await import('./walearn.js').then((m) => m.scheduleWaJobs()).catch(() => {});
    // En çok sorulan sorulardan içerik fikri: haftada bir
    await import('./faqideas.js').then((m) => m.scheduleFaqIdeas()).catch(() => {});
    await import('./learning.js').then((m) => m.scheduleTriage()).catch(() => {});
    await enqueue('fb_note_cleanup', {}, { key: `fbnote:${hour}`, maxAttempts: 1 }).catch(() => {});
    // Rakipler: 6 saatte bir senkron (canlıya yakın takip) + haftada 2 kez otomatik keşif; CEO her sabah kendiliğinden çalışır
    try {
      const six = Math.floor(Date.now() / (6 * 3600e3));
      const { q: dbq } = await import('./db.js');
      for (const c of await dbq<any>(`SELECT id, workspace_id FROM competitors`)) await enqueue('competitor_sync', { competitorId: c.id }, { workspaceId: c.workspace_id, key: `compsync:${c.id}:${six}` }).catch(() => {});
    } catch { /* bir sonraki turda */ }
    await import('./rivals.js').then((m) => m.scheduleRivalDiscovery()).catch(() => {});
    await import('./staffchat.js').then((m) => m.scheduleCeoDaily()).catch(() => {});
    // Pazaryerleri: 5 dakikada bir sipariş ve müşteri sorusu senkronu
    await enqueue('mp_sync_all', {}, { key: `mp_all:${slot}`, maxAttempts: 1 }).catch(() => {});
    scanTimer = setTimeout(tick, ms);
  };
  tick();
  // Instagram yorumları: dakikada bir yokla, yeni yorum hemen yanıtlansın (webhook gelmese de)
  const igTick = async () => {
    await enqueue('ig_comments_poll', {}, { key: `igc:${Math.floor(Date.now() / 60000)}`, maxAttempts: 1 }).catch(() => {});
    // Facebook yorumları + Messenger: 2 dakikada bir
    const m2 = Math.floor(Date.now() / 120000);
    await enqueue('fb_poll', {}, { key: `fbp:${m2}`, maxAttempts: 1 }).catch(() => {});
    // YouTube (Shorts) yorumları: 5 dakikada bir (kota dostu)
    await enqueue('yt_poll', {}, { key: `ytp:${Math.floor(Date.now() / 300000)}`, maxAttempts: 1 }).catch(() => {});
    await enqueue('th_poll', {}, { key: `thp:${Math.floor(Date.now() / 300000)}`, maxAttempts: 1 }).catch(() => {});
    // A/B deneme Reels takibi kaldırıldı (26.11.2026): Instagram'ı Ferhat elle paylaşıyor, RGN AI deneme yayınlayamıyor
    // Web sitesi sipariş paneli: 30 dakikada bir salt okunur senkron
    await enqueue('site_orders_sync_all', {}, { key: `soa:${Math.floor(Date.now() / 1800000)}`, maxAttempts: 1 }).catch(() => {});
    // Yarıda kalmış (takılı) görevleri kurtar
    await reapStaleTasks().catch((e) => console.error('[tasks] reap', e?.message));
    setTimeout(igTick, 60 * 1000);
  };
  igTick();
  // Taslakta kalmış eski yorumlar: açılışta bir kez otomatik yanıt sırasına alınır
  enqueue('ig_backfill_replies', {}, { key: `ig_backfill:${new Date().toISOString().slice(0, 13)}`, maxAttempts: 1 }).catch(() => {});
}
export function stopScanner() {
  if (scanTimer) clearTimeout(scanTimer);
}
