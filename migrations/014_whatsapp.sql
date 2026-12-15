-- WhatsApp: işletme telefondan/panelden yanıtlayınca otomatik asistan o sohbette geçici olarak susar
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS bot_paused_until timestamptz;
CREATE INDEX IF NOT EXISTS messages_provider_msg ON messages(provider_message_id) WHERE provider_message_id IS NOT NULL;
