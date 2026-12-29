-- Local/private backup evidence. An independent archive/provider is separately approved.
ALTER TABLE portfolio.health_observations DROP CONSTRAINT health_observations_provider_check;
ALTER TABLE portfolio.health_observations ADD CONSTRAINT health_observations_provider_check CHECK(provider IN ('database','media','email','local_ai','backup'));
ALTER TABLE portfolio.operational_alerts DROP CONSTRAINT operational_alerts_provider_check;
ALTER TABLE portfolio.operational_alerts ADD CONSTRAINT operational_alerts_provider_check CHECK(provider IN ('database','media','email','backup'));
CREATE TABLE portfolio.backup_manifests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 day date NOT NULL UNIQUE,
 state text NOT NULL CHECK(state IN ('running','verified','failed','expired')),
 attempts int NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 5),
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 checkpoint_at timestamptz,
 expires_at timestamptz NOT NULL,
 schema_hash text CHECK(schema_hash IS NULL OR schema_hash ~ '^[0-9a-f]{64}$'),
 manifest_hash text CHECK(manifest_hash IS NULL OR manifest_hash ~ '^[0-9a-f]{64}$'),
 key_fingerprint text CHECK(key_fingerprint IS NULL OR key_fingerprint ~ '^[0-9a-f]{64}$'),
 table_count int CHECK(table_count>=0),
 row_count int CHECK(row_count>=0),
 media_count int CHECK(media_count>=0),
 new_media_count int CHECK(new_media_count>=0),
 byte_count bigint CHECK(byte_count>=0),
 safe_code text NOT NULL DEFAULT 'backup_running' CHECK(safe_code ~ '^[a-z][a-z0-9_]{0,79}$'),
 CHECK(state NOT IN ('verified','expired') OR (finished_at IS NOT NULL AND checkpoint_at IS NOT NULL AND schema_hash IS NOT NULL AND manifest_hash IS NOT NULL AND key_fingerprint IS NOT NULL AND table_count IS NOT NULL AND row_count IS NOT NULL AND media_count IS NOT NULL AND new_media_count IS NOT NULL AND byte_count IS NOT NULL))
);
CREATE TABLE portfolio.backup_blobs (
 object_id text PRIMARY KEY CHECK(object_id ~ '^[0-9a-f]{64}$'),
 ciphertext_hash text NOT NULL CHECK(ciphertext_hash ~ '^[0-9a-f]{64}$'),
 byte_count int NOT NULL CHECK(byte_count>0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.backup_manifest_blobs (
 manifest_id uuid NOT NULL REFERENCES portfolio.backup_manifests(id),
 object_id text NOT NULL REFERENCES portfolio.backup_blobs(object_id),
 PRIMARY KEY(manifest_id,object_id)
);
CREATE TABLE portfolio.backup_restore_tests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), backup_id uuid NOT NULL REFERENCES portfolio.backup_manifests(id),
 state text NOT NULL CHECK(state IN ('passed','failed')),
 checked_at timestamptz NOT NULL DEFAULT now(),
 duration_ms int NOT NULL CHECK(duration_ms>=0),
 row_count int CHECK(row_count>=0), media_count int CHECK(media_count>=0), tombstones_count int CHECK(tombstones_count>=0),
 permission_checks int CHECK(permission_checks>=0),
 safe_code text NOT NULL CHECK(safe_code ~ '^[a-z][a-z0-9_]{0,79}$'),
 target_kind text NOT NULL DEFAULT 'isolated_test' CHECK(target_kind='isolated_test')
);
CREATE TABLE portfolio.backup_alert_notices (
 alert_id uuid NOT NULL REFERENCES portfolio.operational_alerts(id),
 safe_code text NOT NULL, outbox_id uuid NOT NULL REFERENCES portfolio.email_outbox(id),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(alert_id,safe_code)
);
REVOKE DELETE,TRUNCATE ON portfolio.backup_manifests,portfolio.backup_restore_tests,portfolio.backup_alert_notices FROM portfolio_runtime;
REVOKE UPDATE ON portfolio.backup_restore_tests,portfolio.backup_alert_notices FROM portfolio_runtime;
REVOKE UPDATE,TRUNCATE ON portfolio.backup_blobs,portfolio.backup_manifest_blobs FROM portfolio_runtime;
CREATE FUNCTION portfolio.protect_verified_backup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state='expired' OR (OLD.state='verified' AND
   (NEW.state<>'expired' OR OLD.expires_at>now() OR NEW.version<>OLD.version+1 OR ROW(NEW.id,NEW.day,NEW.attempts,NEW.started_at,NEW.finished_at,NEW.checkpoint_at,NEW.expires_at,NEW.schema_hash,NEW.manifest_hash,NEW.key_fingerprint,NEW.table_count,NEW.row_count,NEW.media_count,NEW.new_media_count,NEW.byte_count) IS DISTINCT FROM
    ROW(OLD.id,OLD.day,OLD.attempts,OLD.started_at,OLD.finished_at,OLD.checkpoint_at,OLD.expires_at,OLD.schema_hash,OLD.manifest_hash,OLD.key_fingerprint,OLD.table_count,OLD.row_count,OLD.media_count,OLD.new_media_count,OLD.byte_count))) THEN
   RAISE EXCEPTION 'Verified backup evidence is immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER backup_manifest_immutable BEFORE UPDATE ON portfolio.backup_manifests FOR EACH ROW EXECUTE FUNCTION portfolio.protect_verified_backup();
