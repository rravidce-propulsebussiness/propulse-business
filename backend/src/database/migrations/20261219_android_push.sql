-- Separate Professionals Android device registry; no existing notification schema changes.
CREATE TABLE IF NOT EXISTS android_push_devices (
  device_id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_version INTEGER NOT NULL,
  fcm_token TEXT NOT NULL UNIQUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_scan_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cursor_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_android_push_devices_scan ON android_push_devices(last_scan_at);
CREATE INDEX IF NOT EXISTS idx_android_push_devices_user ON android_push_devices(user_id);

-- Tokens are private backend data, never available through the Supabase public Data API.
ALTER TABLE android_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE android_push_devices FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON TABLE android_push_devices FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON TABLE android_push_devices FROM authenticated;
  END IF;
END $$;
