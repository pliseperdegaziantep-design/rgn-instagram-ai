-- Geçme oranı %100 gelince numeric(6,4) taşıyor ve Instagram senkronu yarıda kalıyordu
ALTER TABLE ig_media ALTER COLUMN skip_rate TYPE numeric(8,4);
