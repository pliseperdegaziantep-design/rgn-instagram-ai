-- Ölçüm anlık görüntüleri: metrikler artık üzerine yazılıp kaybolmaz; aynı yaştaki videolar karşılaştırılabilir
CREATE TABLE IF NOT EXISTS media_metric_snapshots (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  ig_media_id text NOT NULL,
  observed_on date NOT NULL,
  age_hours int,
  views int, reach int, saved int, shares int, avg_watch_time_ms int, skip_rate numeric(8,4),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ig_media_id, observed_on)
);
-- TikTok gelen kutusuna taslak teslimleri "yayımlandı" değil, "kullanıcı bekleniyor"
UPDATE social_publish_jobs SET status='awaiting_user' WHERE platform='tiktok' AND status='published' AND external_id LIKE 'taslak:%';
