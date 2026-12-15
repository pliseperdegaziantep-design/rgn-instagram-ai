import { one, q } from './db.js';
import { config } from './config.js';

export async function getProductName(): Promise<string> {
  const r = await one<{ value: string }>(`SELECT value FROM platform_settings WHERE key='product_name'`);
  return (r?.value as any) || config.productName;
}

export async function setProductName(name: string) {
  await q(
    `INSERT INTO platform_settings(key,value,updated_at) VALUES ('product_name',$1,now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [JSON.stringify(name)],
  );
}

export async function audit(e: { workspaceId?: string | null; userId?: string | null; action: string; targetType?: string; targetId?: string; meta?: any; ip?: string }) {
  await q(`INSERT INTO audit_events(workspace_id,user_id,action,target_type,target_id,meta,ip) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [
    e.workspaceId ?? null, e.userId ?? null, e.action, e.targetType ?? null, e.targetId ?? null, JSON.stringify(e.meta ?? {}), e.ip ?? null,
  ]);
}
