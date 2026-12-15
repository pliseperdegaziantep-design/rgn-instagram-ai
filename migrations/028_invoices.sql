-- Mali işler: fatura TASLAKLARI ve satıcı bilgileri. Resmi e-Arşiv/e-Fatura kesimi entegratör veya GİB portalı üzerinden yapılır;
-- burada taslak hazırlanır, kullanıcı kestiği faturanın numarasını girerek "kesildi" olarak işaretler.
CREATE TABLE IF NOT EXISTS invoice_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  seller_title text,
  tax_office text,
  tax_no text,
  address text,
  phone text,
  email text,
  default_vat_rate numeric(5,2),
  prices_include_vat boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','site','marketplace')),
  source_id text,
  source_label text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','cancelled')),
  invoice_no text,
  invoice_date date,
  buyer_name text NOT NULL,
  buyer_id_no text,
  buyer_tax_office text,
  buyer_address text,
  buyer_email text,
  buyer_phone text,
  lines jsonb NOT NULL DEFAULT '[]',
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  vat_total numeric(14,2) NOT NULL DEFAULT 0,
  total numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'TRY',
  note text,
  created_by uuid REFERENCES users(id),
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_ws_idx ON invoices(workspace_id, created_at DESC);
-- Aynı sipariş için iptal edilmemiş tek fatura
CREATE UNIQUE INDEX IF NOT EXISTS invoices_source_uniq ON invoices(workspace_id, source_type, source_id) WHERE source_id IS NOT NULL AND status <> 'cancelled';
