// Planlı videolar: RGN AI'ın paylaşacağı (ve son 3 günde paylaştığı) bütün videolar tek listede, platform durumlarıyla
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, idParam, bad, notFound } from './http.js';
import { signedMediaUrl } from './meta/instagram.js';

export async function registerPlanned(app: FastifyInstance) {
  app.get('/api/ws/planned', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const rows = await q<any>(
      `SELECT c.id, c.title, c.format, c.status, c.scheduled_at, c.video_key, c.trial, c.trial_status,
              (SELECT row_to_json(j) FROM (SELECT status, error, publish_at, ig_media_id FROM ig_publish_jobs WHERE content_item_id=c.id) j) ig,
              (SELECT coalesce(json_agg(json_build_object('platform',platform,'status',status,'error',error,'external_id',external_id) ORDER BY platform),'[]'::json) FROM social_publish_jobs WHERE content_item_id=c.id) social,
              (SELECT json_build_object('id',b.id,'has_media',b.video_key IS NOT NULL,'status',b.status,'trial_status',b.trial_status,'scheduled_at',b.scheduled_at) FROM content_items b WHERE b.ab_parent_id=c.id AND b.ab_role='B' LIMIT 1) b
         FROM content_items c
        WHERE c.workspace_id=$1 AND c.ab_parent_id IS NULL AND c.format IN ('reels_script','video_post','autopost')
          AND c.status IN ('approved','scheduled','published') AND c.scheduled_at IS NOT NULL
          AND c.scheduled_at > now() - interval '3 days'
        ORDER BY c.scheduled_at LIMIT 150`,
      [ctx.workspaceId],
    );
    return rows.map((r) => ({ ...r, preview: r.video_key ? signedMediaUrl(r.video_key, 3 * 3600) : null, has_media: !!r.video_key, video_key: undefined }));
  });
  // Elle paylaşılan Instagram videosu: henüz hiçbir içerik kartına bağlanmamış son Reels'ler
  app.get('/api/ws/planned/ig-candidates', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    return q(
      `SELECT m.ig_media_id, m.caption, m.permalink, m.posted_at, m.views FROM ig_media m
        WHERE m.workspace_id=$1 AND (m.media_product_type='REELS' OR m.media_type='VIDEO') AND m.posted_at > now() - interval '10 days'
          AND NOT EXISTS (SELECT 1 FROM ig_publish_jobs j WHERE j.workspace_id=$1 AND j.ig_media_id=m.ig_media_id)
        ORDER BY m.posted_at DESC LIMIT 12`,
      [ctx.workspaceId],
    );
  });
  // "Instagram'da paylaştım": gerçek Reel karta bağlanır; içerik ancak şimdi yayımlanmış sayılır
  app.post('/api/ws/content/:id/ig-shared', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z.object({ ig_media_id: z.string().trim().min(3).max(64) }).parse(req.body);
    const m = await one<any>(`SELECT ig_media_id, posted_at FROM ig_media WHERE workspace_id=$1 AND ig_media_id=$2`, [ctx.workspaceId, b.ig_media_id]);
    if (!m) throw notFound('Bu Reel henüz RGN AI\'ye gelmemiş; birkaç dakika sonra tekrar deneyin.');
    const used = await one<any>(`SELECT 1 FROM ig_publish_jobs WHERE workspace_id=$1 AND ig_media_id=$2 AND content_item_id<>$3`, [ctx.workspaceId, b.ig_media_id, id]);
    if (used) throw bad('Bu Reel başka bir içeriğe bağlı.');
    const j = await one<any>(`UPDATE ig_publish_jobs SET status='published', ig_media_id=$3, error=NULL, updated_at=now() WHERE content_item_id=$1 AND workspace_id=$2 AND status IN ('manual','queued') RETURNING id`, [id, ctx.workspaceId, b.ig_media_id]);
    if (!j) throw bad('Bu içerik için bekleyen bir Instagram paylaşımı yok.');
    await q(`UPDATE content_items SET status='published', ig_media_id=$3, updated_at=now() WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId, b.ig_media_id]);
    return { ok: true, posted_at: m.posted_at };
  });
}
