-- Hesap başına giriş kilidi sorgusu için
CREATE INDEX IF NOT EXISTS audit_events_action_created_idx ON audit_events(action, created_at DESC);
