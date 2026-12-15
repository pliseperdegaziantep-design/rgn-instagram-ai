-- Marka hafızasındaki senaryoyu içerik stüdyosuna gönderme: kaynak bölüm izi (aynı bölüm iki kez gönderilmesin)
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS source_ref text;
CREATE INDEX IF NOT EXISTS content_items_source_ref_idx ON content_items(workspace_id, source_ref) WHERE source_ref IS NOT NULL;
