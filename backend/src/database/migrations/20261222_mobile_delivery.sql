-- Increment per-stream counters inside the writer transaction. Concurrent writers
-- cannot commit a higher cursor before a lower one becomes visible.
CREATE TABLE IF NOT EXISTS mobile_stream_heads (
  stream TEXT PRIMARY KEY, version BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS mobile_changes (
  stream TEXT NOT NULL REFERENCES mobile_stream_heads(stream) ON DELETE CASCADE,
  record_id BIGINT NOT NULL, version BIGINT NOT NULL, deleted BOOLEAN NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(stream,record_id), UNIQUE(stream,version)
);
ALTER TABLE mobile_stream_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE mobile_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mobile_changes,mobile_stream_heads FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON mobile_changes,mobile_stream_heads FROM anon;
  END IF;
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON mobile_changes,mobile_stream_heads FROM authenticated;
  END IF;
END $$;
ALTER TABLE android_push_devices ADD COLUMN IF NOT EXISTS event_cursor BIGINT;
CREATE OR REPLACE FUNCTION pp_mobile_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE s TEXT; v BIGINT; rid BIGINT;
BEGIN
  IF TG_TABLE_NAME='leads' THEN
    s:='leads';
    IF NEW.status IS DISTINCT FROM 'available' THEN RETURN NEW; END IF;
    IF TG_OP='UPDATE' AND OLD.status='available' THEN RETURN NEW; END IF;
  ELSE
    s:='notifications:'||CASE WHEN TG_OP='DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  END IF;
  rid:=CASE WHEN TG_OP='DELETE' THEN OLD.id ELSE NEW.id END;
  INSERT INTO mobile_stream_heads(stream,version) VALUES(s,1)
  ON CONFLICT(stream) DO UPDATE SET version=mobile_stream_heads.version+1 RETURNING version INTO v;
  INSERT INTO mobile_changes(stream,record_id,version,deleted) VALUES(s,rid,v,TG_OP='DELETE')
  ON CONFLICT(stream,record_id) DO UPDATE SET version=EXCLUDED.version,deleted=EXCLUDED.deleted,changed_at=clock_timestamp();
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pp_lead_event ON leads;
CREATE TRIGGER pp_lead_event AFTER INSERT OR UPDATE OF status ON leads FOR EACH ROW EXECUTE FUNCTION pp_mobile_change();
DROP TRIGGER IF EXISTS pp_notification_event ON notifications;
CREATE TRIGGER pp_notification_event AFTER INSERT OR UPDATE OF read_at,title,message OR DELETE ON notifications FOR EACH ROW EXECUTE FUNCTION pp_mobile_change();
