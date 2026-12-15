-- Web sitesi sipariş paneli (pliseperdegaziantep.com /panel) — salt okunur senkron
CREATE TABLE IF NOT EXISTS site_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid REFERENCES connections(id) ON DELETE SET NULL,
  order_no text NOT NULL,
  status text,
  source text,
  customer_name text,
  phone text,
  city text,
  delivery text,
  payment text,
  total numeric(12,2),
  m2 numeric(10,2),
  quantity int,
  lines jsonb NOT NULL DEFAULT '[]',
  cards jsonb NOT NULL DEFAULT '[]',
  attribution jsonb,
  revenue numeric(12,2),
  paid boolean,
  order_date timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, order_no)
);
CREATE INDEX IF NOT EXISTS site_orders_ws_date ON site_orders(workspace_id, order_date DESC);

-- Ölçü hatası kayıtları: tarih, hata türü, çözüm → "en sık hata" listesi
CREATE TABLE IF NOT EXISTS site_measure_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  order_no text,
  issue_type text NOT NULL,
  note text,
  solution text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS site_measure_issues_ws ON site_measure_issues(workspace_id, created_at DESC);
