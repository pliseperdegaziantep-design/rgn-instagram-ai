-- Optional. Apply only through the independently controlled provisioning transaction.
ALTER TABLE ig_dispatch ADD COLUMN receipt jsonb,
  ADD COLUMN processed_at timestamptz,
  ADD CONSTRAINT ig_receipt_shape CHECK(receipt IS NULL OR
    (state='answered' AND jsonb_typeof(receipt)='object'));
CREATE TABLE ig_clearance (
  workspace_id uuid NOT NULL, run_id uuid NOT NULL, attempt integer NOT NULL,
  started_at timestamptz NOT NULL, stopped_at timestamptz NOT NULL,
  provider_terminal_at timestamptz NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('not_processed','settled_no_replay')),
  evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),
  verified_by uuid NOT NULL REFERENCES users(id), verified_at timestamptz NOT NULL,
  lock_pad boolean,
  PRIMARY KEY(workspace_id,run_id,attempt),
  FOREIGN KEY(workspace_id,run_id,attempt) REFERENCES ig_dispatch(workspace_id,run_id,attempt),
  CHECK (least(stopped_at,provider_terminal_at)>=started_at
    AND verified_at>=greatest(stopped_at,provider_terminal_at))
);
-- Preserve legacy observations exactly. No invented media attribution or duration.
CREATE TABLE ig_arm_media (
  workspace_id uuid NOT NULL, idea_id uuid NOT NULL, variant text NOT NULL CHECK(variant IN ('A','B')),
  account_id uuid NOT NULL, media_id text NOT NULL CHECK(media_id ~ '^[1-9][0-9]{0,39}$'),
  duration numeric CHECK(duration>0), bound_by uuid NOT NULL REFERENCES users(id),
  bound_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(workspace_id,idea_id,variant), UNIQUE(workspace_id,media_id),
  FOREIGN KEY(workspace_id,idea_id) REFERENCES content_ideas(workspace_id,id)
);
ALTER TABLE ig_studio_observations ADD COLUMN media_ref text, ADD COLUMN review_digest text;
ALTER TABLE ig_arm_media ADD CONSTRAINT ig_arm_pair UNIQUE(workspace_id,idea_id,variant,media_id);
ALTER TABLE ig_studio_observations ADD CONSTRAINT ig_arm_identity
  FOREIGN KEY(workspace_id,idea_id,variant,media_ref)
  REFERENCES ig_arm_media(workspace_id,idea_id,variant,media_id);
ALTER TABLE ig_studio_observations ADD CONSTRAINT ig_provenance
  CHECK(media_ref IS NOT NULL AND review_digest IS NOT NULL AND review_digest ~ '^[a-f0-9]{64}$') NOT VALID;
ALTER TABLE content_ideas ADD CONSTRAINT ig_no_legacy_publish
  CHECK(source IS DISTINCT FROM 'ppg_ig11' OR content_item_id IS NULL);
