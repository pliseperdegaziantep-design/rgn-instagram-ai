-- Aşama 3–6: CRM, takvim, fiyat kuralları, davetler, bağlantılar, gelen kutusu, otomasyon, API, site
-- ===== CRM =====
CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  tax_no text,
  city text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON companies(workspace_id);

CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  name text NOT NULL,
  phone text,
  email text,
  city text,
  source text,                         -- web_form | manual | instagram | whatsapp | import
  tags text[] NOT NULL DEFAULT '{}',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON contacts(workspace_id);
CREATE INDEX ON contacts(workspace_id, phone);
CREATE INDEX ON contacts(workspace_id, lower(email));

-- Farklı kanallardaki kayıtlar için eşleşme önerileri: belirsiz eşleşme otomatik birleştirilmez
CREATE TABLE contact_match_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  contact_a uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  contact_b uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending', -- pending | merged | dismissed
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE deal_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
  name text NOT NULL,
  position int NOT NULL,
  kind text NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost'))
);
CREATE INDEX ON deal_stages(pipeline_id, position);

CREATE TABLE deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL REFERENCES pipelines(id),
  stage_id uuid NOT NULL REFERENCES deal_stages(id),
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text,                       -- ör. olcu_montaj | demonte | bayi | kumas | proje
  estimated_value numeric(14,2),
  actual_value numeric(14,2),          -- gerçekleşen satış (CRM'de doğrulanan)
  currency text NOT NULL DEFAULT 'TRY',
  lost_reason text,
  next_followup_at timestamptz,
  owner_id uuid REFERENCES users(id),
  source text,
  utm jsonb NOT NULL DEFAULT '{}',
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON deals(workspace_id, stage_id);

CREATE TABLE deal_activities (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  kind text NOT NULL,                  -- note | stage_change | quote | ai
  body text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}',
  user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id uuid,
  title text NOT NULL,
  due_at timestamptz NOT NULL,
  assignee_id uuid REFERENCES users(id),
  done_at timestamptz,
  created_by_kind text NOT NULL DEFAULT 'user', -- user | ai | automation
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON followups(workspace_id, due_at) WHERE done_at IS NULL;

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  amount numeric(14,2) NOT NULL,
  currency text NOT NULL DEFAULT 'TRY',
  source text NOT NULL DEFAULT 'manual', -- manual | crm | import
  external_ref text,
  ordered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, external_ref)
);

-- ===== Sürümlü fiyat / teklif kuralları =====
CREATE TABLE pricing_rule_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  version int NOT NULL,
  rules jsonb NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name, version)
);
CREATE TABLE quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals(id) ON DELETE SET NULL,
  rule_set_id uuid NOT NULL REFERENCES pricing_rule_sets(id),
  rule_version int NOT NULL,
  input jsonb NOT NULL,
  lines jsonb NOT NULL,
  total numeric(14,2) NOT NULL,
  currency text NOT NULL,
  status text NOT NULL DEFAULT 'draft',  -- draft | sent | accepted | rejected
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===== Ekip davetleri =====
CREATE TABLE invitations (
  id text PRIMARY KEY,                  -- sha256(token)
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL,
  invited_by uuid REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz
);

-- ===== Bağlantılar (entegrasyonlar) =====
CREATE TABLE connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,               -- web_form | meta | instagram | whatsapp | google_ads | ga4 | tiktok | email
  status text NOT NULL,                 -- connected | missing_permission | pending_review | expired | unsupported | not_connected
  display_name text,
  external_account_id text,
  scopes text[] NOT NULL DEFAULT '{}',
  token_enc text,                       -- AES-256-GCM
  token_expires_at timestamptz,
  public_key text UNIQUE,               -- web formu gibi herkese açık uç noktalar için
  config jsonb NOT NULL DEFAULT '{}',
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, provider, external_account_id)
);

CREATE TABLE webhook_events (
  id bigserial PRIMARY KEY,
  provider text NOT NULL,
  event_id text NOT NULL,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  processed_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

-- ===== Ortak gelen kutusu =====
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid REFERENCES connections(id) ON DELETE SET NULL,
  channel text NOT NULL,                -- web_form | manual | instagram | whatsapp | email
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  subject text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','closed')),
  assignee_id uuid REFERENCES users(id),
  tags text[] NOT NULL DEFAULT '{}',
  is_unread boolean NOT NULL DEFAULT true,
  needs_human boolean NOT NULL DEFAULT false,
  last_inbound_at timestamptz,
  first_response_at timestamptz,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON conversations(workspace_id, last_message_at DESC);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('in','out','note')),
  body text NOT NULL,
  author_id uuid REFERENCES users(id),
  -- Gönderim durumu yalnızca sağlayıcının bildirdiği ölçüde: draft | manual_sent | queued | sent | delivered | read | failed
  delivery_status text,
  provider_message_id text,
  idempotency_key text UNIQUE,
  citations jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON messages(conversation_id, created_at);

-- ===== Otomasyonlar =====
CREATE TABLE automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  trigger text NOT NULL,                -- lead.created | conversation.unanswered | content.approved | deal.stage_changed
  conditions jsonb NOT NULL DEFAULT '[]',
  actions jsonb NOT NULL DEFAULT '[]',
  is_enabled boolean NOT NULL DEFAULT false,
  daily_limit int NOT NULL DEFAULT 50,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE automation_runs (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  automation_id uuid NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  dry_run boolean NOT NULL DEFAULT false,
  status text NOT NULL,                 -- success | skipped | failed | limit
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON automation_runs(automation_id, event_key) WHERE NOT dry_run;
ALTER TABLE workspaces ADD COLUMN automations_paused boolean NOT NULL DEFAULT false;

-- ===== Araştırma =====
CREATE TABLE research_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,                   -- competitor_content | competitor_ad | note
  competitor text,
  url text,
  observed_at date NOT NULL,
  summary text NOT NULL,
  running_since date,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===== API anahtarları =====
CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===== Tanıtım sitesi =====
CREATE TABLE demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  company text,
  message text,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings(key, value) VALUES
 ('legal_privacy', '"Bu gizlilik metni taslaktır. Yayından önce hukuk danışmanınızla düzenleyin."'),
 ('legal_terms', '"Bu kullanım koşulları metni taslaktır. Yayından önce hukuk danışmanınızla düzenleyin."')
ON CONFLICT DO NOTHING;

ALTER TABLE content_items ADD COLUMN preserved_attributes text[] NOT NULL DEFAULT '{}';
ALTER TABLE tasks ADD COLUMN parent_id uuid REFERENCES tasks(id) ON DELETE CASCADE;
ALTER TABLE tasks ADD COLUMN deal_id uuid;

-- ===== Bildirimler =====
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  link text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, dedupe_key)
);

-- ===== Reklam metrikleri (API bağlantısı yokken CSV içe aktarma) =====
CREATE TABLE ad_metrics (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source text NOT NULL,                 -- csv_import | meta_api | google_ads_api
  platform text NOT NULL,               -- meta | google | tiktok | other
  date date NOT NULL,
  campaign text NOT NULL,
  spend numeric(14,2),
  impressions bigint,
  clicks bigint,
  leads int,
  platform_conversions int,
  currency text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, source, platform, date, campaign)
);
