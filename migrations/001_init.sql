-- RGN AI — ilk şema. Tüm iş verisi workspace_id ile bölümlenir.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TABLE platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  timezone text NOT NULL DEFAULT 'Europe/Istanbul',
  is_platform_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,                -- sha256(token)
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_workspace_id uuid,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_agent text
);
CREATE INDEX ON sessions(user_id);

CREATE TABLE password_resets (
  id text PRIMARY KEY,                -- sha256(token)
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

-- Gerçek e-posta sağlayıcısı bağlanana kadar giden e-postalar burada bekler.
CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending', -- pending | sent | failed | no_provider
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  plan text NOT NULL DEFAULT 'pilot',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  industry text,
  brand_description text,
  tone_of_voice text,
  target_audience text,
  timezone text NOT NULL DEFAULT 'Europe/Istanbul',
  monthly_token_limit bigint NOT NULL DEFAULT 2000000,
  monthly_cost_limit_usd numeric(10,4) NOT NULL DEFAULT 20,
  max_concurrent_tasks int NOT NULL DEFAULT 3,
  onboarding_step int NOT NULL DEFAULT 0,
  is_test_data boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','editor','agent','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

-- Kaynaklı marka hafızası
CREATE TABLE knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  kind text NOT NULL,                 -- note | faq | price_list | campaign | policy | file | web
  mime_type text,
  file_name text,
  storage_key text,
  version int NOT NULL DEFAULT 1,
  valid_from date,
  valid_until date,
  status text NOT NULL DEFAULT 'queued', -- queued | processing | ready | failed
  error text,
  raw_text text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON knowledge_sources(workspace_id);

CREATE TABLE knowledge_chunks (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
  source_version int NOT NULL,
  idx int NOT NULL,
  section text,
  content text NOT NULL,
  tsv tsvector NOT NULL
);
CREATE INDEX ON knowledge_chunks USING gin(tsv);
CREATE INDEX ON knowledge_chunks(workspace_id, source_id);
CREATE INDEX ON knowledge_chunks USING gin(content gin_trgm_ops);

-- Doğrulanmış iş bilgileri (fiyat, teslim süresi, garanti, telefon...). Model bunları tahmin etmez.
CREATE TABLE verified_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  category text NOT NULL,             -- price | delivery | warranty | contact | stock | other
  label text NOT NULL,
  value text NOT NULL,
  unit text,
  valid_until date,
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON verified_facts(workspace_id);

-- Görevler (YZ ekibi)
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id),
  agent_role text NOT NULL,
  goal text NOT NULL,
  input jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued', -- queued | running | succeeded | failed | cancelled | blocked
  stage text,
  error text,
  sources_used jsonb NOT NULL DEFAULT '[]',
  output jsonb,
  content_item_id uuid,
  provider text,
  model text,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  steps int NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON tasks(workspace_id, created_at DESC);

-- İçerik stüdyosu
CREATE TABLE content_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  format text NOT NULL,               -- reels_script | caption | ad_copy | story_series | carousel | blog | email | idea_list
  channel text,
  goal text,
  cta text,
  language text NOT NULL DEFAULT 'tr',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','approved','scheduled','published','failed')),
  body text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]',
  scheduled_at timestamptz,
  assignee_id uuid REFERENCES users(id),
  current_version int NOT NULL DEFAULT 1,
  task_id uuid,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON content_items(workspace_id, updated_at DESC);

CREATE TABLE content_versions (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  content_item_id uuid NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  version int NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  edited_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (content_item_id, version)
);

-- Onay bekleyen işlemler
CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,                 -- content_publish | message_send | budget_change | knowledge_suggestion
  ref_id uuid,
  summary text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  requested_by uuid REFERENCES users(id),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON approvals(workspace_id, status);

-- Kullanım ölçümü: gerçek sağlayıcı tüketimi
CREATE TABLE usage_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id),
  task_id uuid,
  provider text NOT NULL,
  model text NOT NULL,
  input_tokens int NOT NULL,
  output_tokens int NOT NULL,
  cost_usd numeric(10,6) NOT NULL,
  provider_request_id text,
  is_mock boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON usage_events(workspace_id, created_at);

-- Kalıcı arka plan iş kuyruğu
CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL,
  idempotency_key text UNIQUE,
  status text NOT NULL DEFAULT 'pending', -- pending | running | done | failed | cancelled
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON jobs(status, run_after);

-- Denetim kaydı (yönetici erişimi dahil)
CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid,
  user_id uuid,
  action text NOT NULL,
  target_type text,
  target_id text,
  meta jsonb NOT NULL DEFAULT '{}',
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_events(workspace_id, created_at DESC);

INSERT INTO platform_settings(key, value) VALUES ('product_name', '"RGN AI"');
