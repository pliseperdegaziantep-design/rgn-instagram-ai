-- Site sohbet balonu: markanın kendi logosu
ALTER TABLE chat_widgets ADD COLUMN IF NOT EXISTS logo_url text;
