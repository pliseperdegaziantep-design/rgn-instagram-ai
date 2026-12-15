-- Instagram bağlantısı, Reels analizi, rakip takibi, hashtag araştırması, deneyler, Reels yayınlama
CREATE TABLE oauth_states (
  id text PRIMARY KEY,                 -- sha256(state)
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE ig_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  ig_user_id text NOT NULL,
  page_id text NOT NULL,
  username text,
  name text,
  profile_picture_url text,
  followers_count int,
  media_count int,
  page_token_enc text NOT NULL,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, ig_user_id)
);

CREATE TABLE ig_account_snapshots (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  ig_account_id uuid NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
  day date NOT NULL,
  followers_count int,
  media_count int,
  UNIQUE (ig_account_id, day)
);

CREATE TABLE ig_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  ig_account_id uuid NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
  ig_media_id text NOT NULL,
  media_type text,
  media_product_type text,
  caption text,
  permalink text,
  thumbnail_url text,
  posted_at timestamptz,
  like_count int,
  comments_count int,
  -- Reels istatistikleri (son senkron)
  views int,
  reach int,
  saved int,
  shares int,
  total_interactions int,
  avg_watch_time_ms int,
  total_watch_time_ms bigint,
  skip_rate numeric(6,4),
  insights_synced_at timestamptz,
  insights_error text,
  -- YZ etiketleri: kanca türü, konu, format, CTA
  ai_tags jsonb,
  transcript text,
  content_item_id uuid REFERENCES content_items(id) ON DELETE SET NULL,
  UNIQUE (ig_account_id, ig_media_id)
);
CREATE INDEX ON ig_media(workspace_id, posted_at DESC);

CREATE TABLE competitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  username text NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending', -- pending | ok | not_business | error
  last_error text,
  name text,
  biography text,
  followers_count int,
  media_count int,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, username)
);

CREATE TABLE competitor_snapshots (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  competitor_id uuid NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  day date NOT NULL,
  followers_count int,
  media_count int,
  UNIQUE (competitor_id, day)
);

CREATE TABLE competitor_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  competitor_id uuid NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  ig_media_id text NOT NULL,
  media_type text,
  media_product_type text,
  caption text,
  permalink text,
  posted_at timestamptz,
  like_count int,
  comments_count int,
  view_count int,
  observed_at timestamptz NOT NULL DEFAULT now(),
  ai_tags jsonb,
  UNIQUE (competitor_id, ig_media_id)
);
CREATE INDEX ON competitor_media(workspace_id, posted_at DESC);

CREATE TABLE hashtag_queries (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  ig_account_id uuid NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
  hashtag text NOT NULL,
  hashtag_id text,
  first_queried_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ig_account_id, hashtag)
);
CREATE TABLE hashtag_media (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  hashtag text NOT NULL,
  kind text NOT NULL,                 -- top | recent
  ig_media_id text NOT NULL,
  media_type text,
  caption text,
  permalink text,
  posted_at timestamptz,
  like_count int,
  comments_count int,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, hashtag, kind, ig_media_id)
);

-- Deneyler: her öneri ölçülebilir hipotez olarak kaydedilir, sonucu Reels verisinden hesaplanır
CREATE TABLE experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  hypothesis text NOT NULL,
  variable text,                       -- örn. kanca türü: soru vs iddia
  metric text NOT NULL,                -- views_ratio | share_rate | save_rate | interactions_rate | avg_watch_time
  target numeric NOT NULL,             -- başarı eşiği (örn. medyanın 1.3 katı ya da oran)
  status text NOT NULL DEFAULT 'planned', -- planned | running | won | lost | inconclusive
  content_item_ids uuid[] NOT NULL DEFAULT '{}',
  ig_media_ids text[] NOT NULL DEFAULT '{}',
  result jsonb,
  learned text,
  source_task_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

-- Reels yayın işleri (onaylı içerikten)
CREATE TABLE ig_publish_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  ig_account_id uuid NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
  content_item_id uuid NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  video_key text NOT NULL,             -- storage anahtarı
  caption text NOT NULL,
  container_id text,
  status text NOT NULL DEFAULT 'queued', -- queued | uploading | processing | publishing | published | failed | needs_check
  ig_media_id text,
  error text,
  approved_by uuid REFERENCES users(id),
  publish_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (content_item_id)
);

ALTER TABLE content_items ADD COLUMN video_key text;
ALTER TABLE content_items ADD COLUMN ig_media_id text;
ALTER TABLE conversations ADD COLUMN external_thread_id text;
CREATE UNIQUE INDEX ON conversations(workspace_id, channel, external_thread_id) WHERE external_thread_id IS NOT NULL;
ALTER TABLE messages ADD COLUMN external_ref text;
CREATE UNIQUE INDEX ON messages(conversation_id, external_ref) WHERE external_ref IS NOT NULL;
ALTER TABLE messages ADD COLUMN meta jsonb NOT NULL DEFAULT '{}';
ALTER TABLE ig_accounts ADD COLUMN biography text, ADD COLUMN website text, ADD COLUMN ai_profile jsonb;
