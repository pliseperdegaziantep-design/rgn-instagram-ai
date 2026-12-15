-- Video merkezi: yapay zekânın yazdığı SEO/GEO başlık, açıklama, etiket ve anahtar kelimeler
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS seo jsonb;
