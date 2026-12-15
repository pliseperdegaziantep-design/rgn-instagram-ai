-- Otomatik paylaşım: Reels, gönderi ve hikâye üretimi + yayın
ALTER TABLE ig_publish_jobs ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'reels';
ALTER TABLE ig_publish_jobs ADD COLUMN IF NOT EXISTS media_keys text[] NOT NULL DEFAULT '{}';
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS media_kind text;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS media_keys text[] NOT NULL DEFAULT '{}';
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS media_id uuid;

CREATE TABLE IF NOT EXISTS autopost_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  reels_per_week int NOT NULL DEFAULT 3,
  posts_per_week int NOT NULL DEFAULT 3,
  stories_per_day int NOT NULL DEFAULT 2,
  post_times text[] NOT NULL DEFAULT '{12:30,20:00}',
  story_times text[] NOT NULL DEFAULT '{10:30,15:30,21:30}',
  story_after_post boolean NOT NULL DEFAULT true,
  reuse_media boolean NOT NULL DEFAULT true,
  caption_note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS media_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('image','video')),
  key text NOT NULL,
  story_key text,
  name text,
  note text,
  used_count int NOT NULL DEFAULT 0,
  story_used_count int NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_library_ws ON media_library(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS content_items_autopost ON content_items(workspace_id, scheduled_at) WHERE format='autopost';
