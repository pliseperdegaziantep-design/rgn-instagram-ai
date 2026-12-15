-- Site botu: sitenin canlı fiyat uç noktası (ör. https://pliseperdegaziantep.com/api/shop)
ALTER TABLE chat_widgets ADD COLUMN IF NOT EXISTS pricing_base text;
