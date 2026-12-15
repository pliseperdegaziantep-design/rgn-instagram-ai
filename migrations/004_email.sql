ALTER TABLE email_outbox ADD COLUMN workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;
ALTER TABLE email_outbox ADD COLUMN sent_at timestamptz;
ALTER TABLE email_outbox ADD COLUMN error text;
ALTER TABLE email_outbox ADD COLUMN provider_message_id text;
