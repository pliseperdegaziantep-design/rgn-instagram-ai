-- 038: RGN AI talepleri -> pliseperdegaziantep.com Müşteri Talepleri köprüsü (yerel kopya + durum).
-- Ad/telefon BURADA TUTULMAZ (contacts tablosundan okunur); yalnız siteye giden kısa istek, ilçe/il, kanal ve sitenin döndürdüğü
-- talep no / aşama / sorumlu saklanır. Bu dosyanın uygulandığı andan ÖNCEKİ görüşmeler siteye gönderilmez (geriye dönük yok).
CREATE TABLE IF NOT EXISTS site_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  channel text NOT NULL,                 -- sitenin kanal adı: instagram, facebook, whatsapp, site_sohbet, web_form, telefon, diger ...
  istek text,                            -- kısa istek (telefon/e-posta/bağlantı ayıklanmış, en fazla 300)
  city text,
  district text,
  service text CHECK (service IS NULL OR service IN ('montajli','demonte')),
  status text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor','iletildi','hata','gecersiz')),
  site_ref text,
  site_stage text NOT NULL DEFAULT 'yeni' CHECK (site_stage IN ('yeni','iletisim','kesif','teklif','siparis','kayip')),
  site_assignee text,
  site_lost_reason text,
  site_duplicate boolean NOT NULL DEFAULT false,
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS site_leads_conv_uniq ON site_leads (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS site_leads_ws_idx ON site_leads (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS site_leads_status_idx ON site_leads (status, updated_at);
