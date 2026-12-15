-- 040: pliseperdegaziantep.com Plisa V2 sohbetleri -> Site botu gelen kutusu (imzalı sunucu-sunucu aktarım).
-- Aynı chat_sessions tablosu kullanılır; kaynak 'plisa_v2' (eski RGN widget sohbetleri 'rgn_widget').
-- external_id = Plisa oturum kimliği (site tarafı), site_lead_ref = sitenin talep no'su (site zaten talep oluşturduysa).
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'rgn_widget';
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS locale text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS site_lead_ref text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS site_quote_no text;
DO $$ BEGIN
  ALTER TABLE chat_sessions ADD CONSTRAINT chat_sessions_source_chk CHECK (source IN ('rgn_widget','plisa_v2'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS chat_sessions_ext_uniq ON chat_sessions (workspace_id, source, external_id) WHERE external_id IS NOT NULL;
