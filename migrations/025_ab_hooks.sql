-- A/B kanca kuralı (23.11.2026): A kancası tüm platformlarda normal paylaşılır, B kancası Instagram'da deneme olarak
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS ab_parent_id uuid REFERENCES content_items(id) ON DELETE CASCADE;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS ab_role text;
CREATE INDEX IF NOT EXISTS content_items_ab_parent_idx ON content_items(ab_parent_id) WHERE ab_parent_id IS NOT NULL;
ALTER TABLE autopost_settings ALTER COLUMN trial_default SET DEFAULT false;
UPDATE autopost_settings SET trial_default = false;
-- Henüz paylaşılmamış ana içeriklerde eski "deneme" işaretini kaldır (A kancası artık her yerde paylaşılır)
UPDATE content_items SET trial = NULL WHERE status <> 'published' AND ab_role IS NULL AND trial IS NOT NULL AND trial_round = 1;
