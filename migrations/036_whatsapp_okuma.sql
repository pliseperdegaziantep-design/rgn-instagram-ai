-- WhatsApp "yalnız oku / öğren" kipi (15.12.2026): RGN AI WhatsApp'ta müşteriye yazmaz; mesajlardan öğrenir.
-- Tekrar çalıştırılabilir (idempotent).
UPDATE connections SET config = config || '{"learn_only":true,"auto_reply":false}'::jsonb WHERE provider='whatsapp';

-- Öğrenilen soru → cevap çiftleri (metinler KVKK ayıklayıcısından geçmiş, fiyatsız). 12 ay sonra silinir.
CREATE TABLE IF NOT EXISTS wa_learned (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  question_msg_id uuid UNIQUE REFERENCES messages(id) ON DELETE SET NULL,
  qkey text NOT NULL,
  question text NOT NULL DEFAULT '',
  answer text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('learned','asked','known','removed','skipped')),
  msg_at timestamptz NOT NULL,
  upto timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, qkey)
);
CREATE INDEX IF NOT EXISTS wa_learned_ws_status ON wa_learned(workspace_id, status);
CREATE INDEX IF NOT EXISTS wa_learned_conv ON wa_learned(conversation_id, upto);
CREATE INDEX IF NOT EXISTS wa_learned_q_trgm ON wa_learned USING gin (question gin_trgm_ops);
-- Takma adlı sohbet araması ve 12 ay temizliği için
CREATE INDEX IF NOT EXISTS conversations_wa_thread ON conversations(workspace_id, external_thread_id) WHERE channel='whatsapp';
