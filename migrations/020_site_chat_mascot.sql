-- Site sohbet balonu: hareketli maskot (döngü video + kapak görseli)
ALTER TABLE chat_widgets ADD COLUMN IF NOT EXISTS mascot_video_url text;
ALTER TABLE chat_widgets ADD COLUMN IF NOT EXISTS mascot_poster_url text;
