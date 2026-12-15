-- Trend radarı: rakip ve sektör trendlerini kaynaklı olarak izler, işe uyarlama önerir.
CREATE TABLE trend_watch (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  cadence text NOT NULL DEFAULT 'weekly' CHECK (cadence IN ('daily','weekly')),
  topics text[] NOT NULL DEFAULT '{}',
  competitors jsonb NOT NULL DEFAULT '[]',   -- [{name, website?, instagram?}]
  region text NOT NULL DEFAULT 'Türkiye',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trend_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'running',  -- running | done | failed
  trigger text NOT NULL DEFAULT 'manual',  -- manual | schedule
  searches int NOT NULL DEFAULT 0,
  sources jsonb NOT NULL DEFAULT '[]',
  kept int NOT NULL DEFAULT 0,
  dropped int NOT NULL DEFAULT 0,
  cost_usd numeric(10,4) NOT NULL DEFAULT 0,
  is_mock boolean NOT NULL DEFAULT false,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX ON trend_runs(workspace_id, created_at DESC);

CREATE TABLE trend_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid REFERENCES trend_runs(id) ON DELETE SET NULL,
  kind text NOT NULL,          -- rakip_hamlesi | icerik_formati | konu | kampanya | mevsimsel | sektor
  title text NOT NULL,
  summary text NOT NULL,
  why text,
  competitor text,
  adaptation jsonb NOT NULL,   -- {idea, hook, format, cta, caution}
  evidence jsonb NOT NULL,     -- [{type:'web'|'instagram', url, title, note}]
  confidence numeric(3,2) NOT NULL DEFAULT 0.5,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','adopted','dismissed')),
  content_item_id uuid REFERENCES content_items(id) ON DELETE SET NULL,
  is_mock boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON trend_items(workspace_id, created_at DESC);
