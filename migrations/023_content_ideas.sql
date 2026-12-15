-- İçerik önerileri: kanıtlanmış (hesapta tutmuş) ve denenecek video fikirleri; kullanıcı beğendiğini takvime alır
CREATE TABLE IF NOT EXISTS content_idea_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'running',
  error text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE TABLE IF NOT EXISTS content_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid REFERENCES content_idea_runs(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'kanitli',
  topic text NOT NULL,
  hook_a text, hook_b text, box_a text, box_b text,
  flow text, why text, evidence text, test_variable text,
  format text, duration_s int, question text, caption text,
  score int,
  status text NOT NULL DEFAULT 'new',
  content_item_id uuid REFERENCES content_items(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_ideas_ws ON content_ideas(workspace_id, status, created_at DESC);
