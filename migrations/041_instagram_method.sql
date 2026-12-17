-- Yalnız eklemeler. 023/037 satırlarına puan ya da kaynak atama yok.
ALTER TABLE content_idea_runs
  ADD COLUMN ig_request uuid,
  ADD COLUMN ig_input jsonb,
  ADD COLUMN ig_attempt integer,
  ADD COLUMN ig_stage text,
  ADD COLUMN ig_events jsonb;
CREATE UNIQUE INDEX ig_request_once ON content_idea_runs(workspace_id,ig_request) WHERE ig_request IS NOT NULL;
ALTER TABLE content_ideas
  ADD COLUMN ig_slot smallint CHECK (ig_slot BETWEEN 1 AND 3),
  ADD COLUMN ig_plan jsonb,
  ADD COLUMN ig_meeting timestamptz,
  ADD COLUMN ig_review jsonb,
  ADD COLUMN ig_decision jsonb,
  ADD CONSTRAINT ig_idea_shape CHECK (source <> 'ppg_ig11' OR
    (run_id IS NOT NULL AND ig_slot IS NOT NULL AND ig_plan IS NOT NULL AND status IN ('ig_draft','ig_planned')));
CREATE UNIQUE INDEX ig_slot_once ON content_ideas(workspace_id,run_id,ig_slot) WHERE source='ppg_ig11';
CREATE UNIQUE INDEX ig_shoot_once ON content_ideas(workspace_id,ig_meeting) WHERE ig_meeting IS NOT NULL;
CREATE TABLE ig_studio_observations (
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  idea_id uuid NOT NULL REFERENCES content_ideas(id),
  variant text NOT NULL CHECK (variant IN ('A','B')),
  age_hours smallint NOT NULL CHECK (age_hours IN (24,72,168)),
  distribution text NOT NULL CHECK (distribution IN ('organic','paid','unknown')),
  measured_at timestamptz NOT NULL,
  data_at timestamptz NOT NULL,
  published_at timestamptz NOT NULL,
  definition jsonb NOT NULL,
  metrics jsonb NOT NULL,
  entered_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,idea_id,variant,age_hours),
  CHECK(published_at <= data_at AND data_at <= measured_at)
);
