-- Kullanılmayan çalışma alanları yapay zekâ bütçesi harcamasın (Ferhat: yalnızca Plise Perde Gaziantep çalışıyor)
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS ai_paused boolean NOT NULL DEFAULT false;
UPDATE workspaces SET ai_paused=true WHERE name IN ('Plise Perde Outlet','Elexus Ofis Perdeleri','RGN Plise Perde');
-- Otomatik Instagram gönderisi kapalı: Instagram elle paylaşılıyor
UPDATE autopost_settings SET enabled=false WHERE enabled;
