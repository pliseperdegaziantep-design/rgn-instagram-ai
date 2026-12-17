-- Empty trust records. Provision separately after verifying the workspace and
-- source. Separate owner required. Runtime needs SELECT plus UPDATE(lock_pad)
-- for FOR SHARE only. Do not grant DML on any trust-bearing column.
ALTER TABLE content_idea_runs ADD CONSTRAINT ig_run_pair UNIQUE (workspace_id,id);
ALTER TABLE content_ideas ADD CONSTRAINT ig_idea_pair UNIQUE (workspace_id,id);
-- Scope the extra FK to Instagram. Existing legacy run deletion semantics stay intact.
ALTER TABLE content_ideas ADD COLUMN ig_parent uuid GENERATED ALWAYS AS
  (CASE WHEN source='ppg_ig11' THEN run_id END) STORED;
ALTER TABLE content_ideas ADD CONSTRAINT ig_parent_ws FOREIGN KEY(workspace_id,ig_parent)
  REFERENCES content_idea_runs(workspace_id,id) NOT VALID;
ALTER TABLE ig_studio_observations ADD CONSTRAINT ig_obs_ws FOREIGN KEY(workspace_id,idea_id)
  REFERENCES content_ideas(workspace_id,id) NOT VALID;
ALTER TABLE content_ideas VALIDATE CONSTRAINT ig_parent_ws;
ALTER TABLE ig_studio_observations VALIDATE CONSTRAINT ig_obs_ws;

CREATE TABLE ig_brand_binding (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  lock_pad boolean,
  brand_id text UNIQUE NOT NULL,
  brand_snapshot jsonb NOT NULL,
  reviewed_by uuid NOT NULL REFERENCES users(id),
  reviewed_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK(valid_until>reviewed_at),
  revoked_at timestamptz
);
CREATE TABLE ig_claim_evidence (
  lock_pad boolean,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES ig_brand_binding(workspace_id),
  source_id uuid NOT NULL, source_version integer NOT NULL CHECK(source_version>0),
  chunk_id bigint NOT NULL, section text NOT NULL CHECK(length(btrim(section))>0),
  chunk_sha256 text NOT NULL CHECK(chunk_sha256 ~ '^[a-f0-9]{64}$'),
  claim text NOT NULL CHECK(length(btrim(claim))>0),
  verified_by uuid NOT NULL REFERENCES users(id), verified_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK(valid_until>verified_at), revoked_at timestamptz
);
-- No cascade from a knowledge edit. Missing or changed chunks invalidate the join.
CREATE TABLE ig_dispatch (
  workspace_id uuid NOT NULL, run_id uuid NOT NULL, attempt integer NOT NULL CHECK(attempt>0),
  state text NOT NULL CHECK(state IN ('pending','answered','reconciled')),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_by uuid REFERENCES users(id), resolved_at timestamptz,
  PRIMARY KEY(workspace_id,run_id,attempt),
  FOREIGN KEY(workspace_id,run_id) REFERENCES content_idea_runs(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ig_one_pending ON ig_dispatch(workspace_id) WHERE state='pending';
ALTER TABLE content_idea_runs ADD COLUMN ig_operator uuid REFERENCES users(id);
ALTER TABLE content_ideas ADD COLUMN ig_review_history jsonb NOT NULL DEFAULT '[]'::jsonb;
