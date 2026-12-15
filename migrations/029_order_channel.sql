-- Sipariş kaynağı (ölçüm/ROAS): elle atanan kanal. order_ref = 'site:<order_no>' veya 'mp:<marketplace_orders.id>'
CREATE TABLE IF NOT EXISTS order_channel (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  order_ref text NOT NULL,
  channel text NOT NULL,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, order_ref)
);
