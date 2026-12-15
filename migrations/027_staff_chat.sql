-- Personel sohbeti: kullanıcı yapay zekâ personeliyle (CEO, finans, reklam...) serbest sohbet eder.
-- Sohbetler kişiye özeldir (aynı markadaki diğer üyeler görmez); dış işlem yapılmaz.
CREATE TABLE IF NOT EXISTS staff_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_role text NOT NULL,
  title text NOT NULL DEFAULT 'Yeni sohbet',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_chats_ws_user_idx ON staff_chats(workspace_id, user_id, agent_role, updated_at DESC);
CREATE TABLE IF NOT EXISTS staff_chat_messages (
  id bigserial PRIMARY KEY,
  chat_id uuid NOT NULL REFERENCES staff_chats(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_chat_messages_chat_idx ON staff_chat_messages(chat_id, id);
