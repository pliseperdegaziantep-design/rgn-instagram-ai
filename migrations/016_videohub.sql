-- Video merkezi: video başına seçilen paylaşım platformları (NULL = bağlı olan hepsi)
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS platforms text[];
CREATE INDEX IF NOT EXISTS content_items_video_post ON content_items(workspace_id, created_at DESC) WHERE format='video_post';
