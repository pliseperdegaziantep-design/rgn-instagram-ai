-- 039: Site botu gelen kutusu: kurala dayalı çıkarım önbelleği, isteğe bağlı YZ tek satır özeti, kullanıcı başına okundu bilgisi.
-- Telefon numarası BURADA TUTULMAZ: insights yalnız "has_phone" bayrağı taşır; özet metninden telefon/e-posta silinir.
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS insights jsonb;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS insights_msgs int;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS ai_summary text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS ai_summary_msgs int;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS ai_summary_cost numeric(10,4) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS chat_session_reads (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, session_id)
);
-- "Tümünü okundu say": bu andan önce güncellenen sohbetler o kullanıcı için okunmuş sayılır.
CREATE TABLE IF NOT EXISTS chat_inbox_seen (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  seen_all_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace_id)
);
CREATE INDEX IF NOT EXISTS chat_sessions_ws_created_idx ON chat_sessions (workspace_id, created_at DESC);
