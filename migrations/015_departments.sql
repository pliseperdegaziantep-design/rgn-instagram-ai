-- Departmanlar: düzenli yapay zekâ rutinlerinin durumu (açık/kapalı, son çalışma)
CREATE TABLE IF NOT EXISTS department_routines (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  routine_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  last_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  PRIMARY KEY (workspace_id, routine_key)
);
