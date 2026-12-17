import { q, one } from './db.js';

type Handler = (payload: any, job: any) => Promise<void>;
const handlers: Record<string, Handler> = {};

export function registerJob(type: string, h: Handler) {
  handlers[type] = h;
}

/** Kalıcı kuyruk. idempotency_key aynı işin iki kez kuyruğa girmesini engeller. */
export async function enqueue(type: string, payload: any, opts: { workspaceId?: string; key?: string; maxAttempts?: number; delaySec?: number } = {}) {
  const r = await one<{ id: number }>(
    `INSERT INTO jobs(type,payload,workspace_id,idempotency_key,max_attempts,run_after) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' seconds')::interval)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [type, payload, opts.workspaceId ?? null, opts.key ?? null, opts.maxAttempts ?? 3, String(opts.delaySec ?? 0)],
  );
  return r?.id ?? null;
}

export class NonRetryableError extends Error {}

export async function runOnce(): Promise<boolean> {
  // Sunucu çöktüyse 20 dk'dan uzun (video yüklemesi 10 dk sürebilir) "running" kalan işleri geri al
  await q(`UPDATE jobs SET status='pending', locked_at=NULL WHERE status='running' AND locked_at < now() - interval '20 minutes'`);
  const job = await one<any>(
    `UPDATE jobs SET status='running', locked_at=clock_timestamp(), attempts=attempts+1, updated_at=now(),
      payload=CASE WHEN type IN ('ig_method_11','index_source')
        THEN payload||jsonb_build_object('worker',gen_random_uuid()) ELSE payload END
      WHERE id = (SELECT id FROM jobs WHERE status='pending' AND run_after<=now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING *`,
  );
  if (!job) return false;
  const h = handlers[job.type];
  try {
    if (!h) throw new NonRetryableError(`Bilinmeyen iş türü: ${job.type}`);
    await h(job.payload, job);
    await q(`UPDATE jobs SET status='done', locked_at=NULL, updated_at=now() WHERE id=$1
      AND (type NOT IN ('ig_method_11','index_source') OR
        (status='running' AND attempts=$2 AND payload->>'worker'=$3))`,
      [job.id,job.attempts,job.payload?.worker??null]);
  } catch (e: any) {
    const retry = !(e instanceof NonRetryableError) && job.attempts < job.max_attempts && e.retryable !== false;
    await q(
      `UPDATE jobs SET status=$2, locked_at=NULL, last_error=$3, run_after=now() + ($4 || ' seconds')::interval, updated_at=now() WHERE id=$1
        AND (type NOT IN ('ig_method_11','index_source') OR
          (status='running' AND attempts=$5 AND payload->>'worker'=$6))`,
      [job.id, retry ? 'pending' : 'failed', String(e.message ?? e).slice(0, 1000), String(2 ** job.attempts * 5),job.attempts,job.payload?.worker??null],
    );
  }
  return true;
}

let timer: NodeJS.Timeout | null = null;
export function startWorker(intervalMs = 1000) {
  const tick = async () => {
    try {
      while (await runOnce()) {}
    } catch (e) {
      console.error('[worker]', e);
    }
    timer = setTimeout(tick, intervalMs);
  };
  tick();
}
export function stopWorker() {
  if (timer) clearTimeout(timer);
}

/** Testler için: kuyruk boşalana kadar çalıştır (ertelenmiş işler dahil, includeDelayed ile). */
export async function drain(max = 80, includeDelayed = false) {
  for (let i = 0; i < max; i++) {
    if (includeDelayed) await q(`UPDATE jobs SET run_after=now() WHERE status='pending' AND run_after > now()`);
    if (!(await runOnce())) return;
  }
}
