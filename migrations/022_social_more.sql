-- Threads, Pinterest ve X çapraz paylaşımı
ALTER TABLE social_publish_jobs DROP CONSTRAINT IF EXISTS social_publish_jobs_platform_check;
ALTER TABLE social_publish_jobs ADD CONSTRAINT social_publish_jobs_platform_check CHECK (platform IN ('facebook','youtube','tiktok','threads','pinterest','x'));
