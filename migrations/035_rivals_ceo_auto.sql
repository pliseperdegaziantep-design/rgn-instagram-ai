-- Otomatik rakip keşfi + otonom CEO günlük notu
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'; -- manual | auto
CREATE TABLE IF NOT EXISTS competitor_candidates (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  username text NOT NULL,
  found_via text,
  status text NOT NULL DEFAULT 'new', -- added | rejected | removed
  reason text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, username)
);
CREATE TABLE IF NOT EXISTS ceo_briefs (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  day date NOT NULL,
  chat_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, day)
);
