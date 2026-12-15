-- Elle planlanan Reels: video yüklenince planlanan saatte otomatik paylaşım ve yayın sonrası ilk yorum
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS auto_publish boolean NOT NULL DEFAULT false;
ALTER TABLE content_items ADD COLUMN IF NOT EXISTS first_comment text;
