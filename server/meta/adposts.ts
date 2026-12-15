// Reklam gönderileri: Sayfa akışında görünmeyen (dark post) reklam gönderilerinin Facebook ve Instagram kimlikleri.
// Yorum yoklaması bunları da tarar; aksi halde "Fiyatı nedir?" gibi reklam yorumları hiç görülmez.
// Kaynak: bağlı Meta Ads hesabı (ads_read, salt okunur). 10 dakika önbellek.
import { one } from '../db.js';
import { accessToken } from '../integrations/external.js';
import { metaConfig } from './graph.js';

type AdObjects = { fb: string[]; ig: string[] };
const cache = new Map<string, { at: number; v: AdObjects }>();

export async function activeAdObjects(workspaceId: string): Promise<AdObjects> {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.v;
  const empty = { fb: [], ig: [] };
  const conn = await one<any>(`SELECT * FROM connections WHERE workspace_id=$1 AND provider='meta_ads' AND status IN ('connected','expired') ORDER BY updated_at DESC LIMIT 1`, [workspaceId]);
  const acct = conn?.config?.ad_account_id;
  if (!conn || !acct) { cache.set(workspaceId, { at: Date.now(), v: empty }); return empty; }
  try {
    const tok = await accessToken(conn);
    const id = String(acct).startsWith('act_') ? acct : `act_${acct}`;
    const status = encodeURIComponent(JSON.stringify(['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED']));
    const fb = new Set<string>(), ig = new Set<string>();
    let url: string | undefined = `${metaConfig.graphBase}/${metaConfig.version}/${id}/ads?fields=creative{effective_object_story_id,effective_instagram_media_id}&effective_status=${status}&limit=100&access_token=${encodeURIComponent(tok)}`;
    for (let i = 0; i < 3 && url; i++) {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error?.message ?? `Graph ${r.status}`);
      for (const ad of j.data ?? []) {
        if (ad.creative?.effective_object_story_id) fb.add(String(ad.creative.effective_object_story_id));
        if (ad.creative?.effective_instagram_media_id) ig.add(String(ad.creative.effective_instagram_media_id));
      }
      url = j.paging?.next;
    }
    const v = { fb: [...fb].slice(0, 60), ig: [...ig].slice(0, 60) };
    cache.set(workspaceId, { at: Date.now(), v });
    return v;
  } catch (e: any) {
    console.error('[meta] reklam gönderileri alınamadı', e?.message);
    cache.set(workspaceId, { at: Date.now() - 7 * 60000, v: empty }); // 3 dk sonra tekrar dene
    return empty;
  }
}
