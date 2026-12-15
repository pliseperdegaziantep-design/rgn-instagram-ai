-- Temiz başlangıç: Ferhat (26.11.2026) eski satışlar karışmasın, veriler 20 Kasım 2026'dan itibaren sayılsın (silme yok)
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS data_start date;
UPDATE workspaces SET data_start='2026-11-20' WHERE name ILIKE 'Plise Perde Gaziantep%' AND data_start IS NULL;
