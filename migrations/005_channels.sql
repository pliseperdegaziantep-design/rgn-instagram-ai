-- GA4 günlük trafik, TikTok videoları ve hesap anlık görüntüleri
CREATE TABLE ga4_daily (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  date date NOT NULL,
  channel text NOT NULL,
  sessions int, active_users int, key_events numeric(14,2), engaged_sessions int,
  UNIQUE (connection_id, date, channel)
);
CREATE TABLE tiktok_videos (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  title text, description text, share_url text, cover_image_url text, duration int,
  created_at timestamptz,
  view_count bigint, like_count bigint, comment_count bigint, share_count bigint,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, video_id)
);
CREATE TABLE channel_snapshots (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  day date NOT NULL,
  followers bigint, likes bigint, videos int,
  UNIQUE (connection_id, day)
);
