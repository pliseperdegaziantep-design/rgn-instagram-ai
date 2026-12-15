-- Pazaryeri siparişleri (Trendyol, Hepsiburada, Amazon)
CREATE TABLE IF NOT EXISTS marketplace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  provider text NOT NULL,
  external_id text NOT NULL,
  order_number text,
  status text,
  customer_name text,
  city text,
  district text,
  total numeric,
  currency text,
  order_date timestamptz,
  due_date timestamptz,
  cargo jsonb NOT NULL DEFAULT '{}',
  items jsonb NOT NULL DEFAULT '[]',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, external_id)
);
CREATE INDEX IF NOT EXISTS marketplace_orders_ws ON marketplace_orders(workspace_id, order_date DESC);
