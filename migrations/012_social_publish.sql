-- Çapraz paylaşım: Instagram'a planlanan Reels aynı saatte Facebook Sayfası, YouTube Shorts ve TikTok'a da gönderilir
CREATE TABLE IF NOT EXISTS social_publish_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  content_item_id uuid NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('facebook','youtube','tiktok')),
  status text NOT NULL DEFAULT 'queued', -- queued | processing | published | failed
  publish_at timestamptz NOT NULL,
  state jsonb NOT NULL DEFAULT '{}',
  external_id text,
  error text,
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (content_item_id, platform)
);
CREATE INDEX IF NOT EXISTS social_publish_jobs_ws ON social_publish_jobs(workspace_id, status);
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS cross_post boolean NOT NULL DEFAULT true;
