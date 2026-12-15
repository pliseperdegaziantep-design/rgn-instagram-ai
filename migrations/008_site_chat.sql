-- Web sitesi satış botu
CREATE TABLE chat_widgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  public_key text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  bot_name text NOT NULL DEFAULT 'Satış asistanı',
  welcome text NOT NULL DEFAULT 'Merhaba! Ürünler, ölçü, fiyat ve montaj hakkında sorularınızı yanıtlayabilirim.',
  whatsapp text,                       -- devir için (yalnızca rakam, ülke koduyla)
  privacy_url text,
  color text NOT NULL DEFAULT '#1f6feb',
  daily_message_cap int NOT NULL DEFAULT 600,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  widget_id uuid NOT NULL REFERENCES chat_widgets(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  origin text,
  page_url text,
  messages jsonb NOT NULL DEFAULT '[]',  -- [{role:'user'|'bot', text, at}]
  msg_count int NOT NULL DEFAULT 0,
  handoff boolean NOT NULL DEFAULT false,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  consent_at timestamptz,
  cost_usd numeric(10,4) NOT NULL DEFAULT 0,
  is_mock boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON chat_sessions(workspace_id, updated_at DESC);
