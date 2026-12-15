-- Deneme Reels (Trial Reels): yüklenen video önce deneme olarak paylaşılır, takip edilir; tutmazsa yeniden derlenip tekrar denenir
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial boolean;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial_round int NOT NULL DEFAULT 1;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial_parent_id uuid REFERENCES content_items(id) ON DELETE SET NULL;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial_status text;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial_result jsonb;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS trial_checked_at timestamptz;
ALTER TABLE autopost_settings ADD COLUMN IF NOT EXISTS trial_default boolean NOT NULL DEFAULT true;
ALTER TABLE autopost_settings ADD COLUMN IF NOT EXISTS trial_max_rounds int NOT NULL DEFAULT 3;
