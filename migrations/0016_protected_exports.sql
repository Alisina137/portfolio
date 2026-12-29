-- P05-B: short-lived, owner-reviewed, encrypted exports; excluded from backup/restore.
CREATE TABLE portfolio.export_reviews (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL,
 session_digest text NOT NULL CHECK(session_digest ~ '^[a-f0-9]{64}$'),
 intent jsonb NOT NULL CHECK(jsonb_typeof(intent)='object' AND octet_length(intent::text)<=4096),
 purpose_cipher text,
 snapshot_digest text NOT NULL CHECK(snapshot_digest ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 consumed_at timestamptz
);
CREATE TABLE portfolio.export_jobs (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL,
 review_id uuid NOT NULL UNIQUE,
 intent jsonb NOT NULL CHECK(jsonb_typeof(intent)='object' AND octet_length(intent::text)<=4096),
 purpose_cipher text,
 snapshot_digest text NOT NULL CHECK(snapshot_digest ~ '^[a-f0-9]{64}$'),
 record_ids uuid[] NOT NULL DEFAULT '{}' CHECK(cardinality(record_ids)<=500),
 row_count int NOT NULL CHECK(row_count BETWEEN 1 AND 500),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','ready','expired','failed','unknown')),
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 artifact_cipher text,
 artifact_hash text CHECK(artifact_hash IS NULL OR artifact_hash ~ '^[a-f0-9]{64}$'),
 byte_size int CHECK(byte_size BETWEEN 1 AND 5242880),
 safe_code text CHECK(safe_code IN ('scope_changed','generation_failed','expired','retention_disposition','downloaded','integrity_failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
 downloaded_at timestamptz,
 CHECK(expires_at>created_at),
 CHECK((state='ready')=(artifact_cipher IS NOT NULL)),
 CHECK(state<>'ready' OR (artifact_hash IS NOT NULL AND byte_size IS NOT NULL))
);
CREATE INDEX export_jobs_owner ON portfolio.export_jobs(owner_id,created_at DESC,id);
CREATE INDEX export_jobs_active ON portfolio.export_jobs(state,expires_at);
CREATE INDEX export_jobs_records ON portfolio.export_jobs USING gin(record_ids);
CREATE TABLE portfolio.export_download_receipts (
 digest text PRIMARY KEY CHECK(digest ~ '^[a-f0-9]{64}$'),
 job_id uuid NOT NULL REFERENCES portfolio.export_jobs(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL,
 session_digest text NOT NULL CHECK(session_digest ~ '^[a-f0-9]{64}$'),
 exact_version int NOT NULL CHECK(exact_version>0),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX export_receipt_expiry ON portfolio.export_download_receipts(expires_at);
-- A retained-record disposition immediately removes matching ephemeral export artifacts.
-- Queued jobs also fail the snapshot check before generation. No bulk purge of client data.
CREATE FUNCTION portfolio.invalidate_export_after_disposition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.action IN ('purge','expired_unverified') THEN
   UPDATE portfolio.export_jobs SET state='expired', artifact_cipher=NULL, purpose_cipher=NULL,
     record_ids='{}', safe_code='retention_disposition', version=version+1
   WHERE state IN ('queued','ready','unknown') AND record_ids @> ARRAY[NEW.record_id];
   DELETE FROM portfolio.export_download_receipts d USING portfolio.export_jobs j
   WHERE d.job_id=j.id AND j.state='expired';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_export_after_disposition AFTER INSERT ON portfolio.retention_ledger
 FOR EACH ROW EXECUTE FUNCTION portfolio.invalidate_export_after_disposition();
REVOKE TRUNCATE ON portfolio.export_reviews,portfolio.export_jobs,portfolio.export_download_receipts FROM portfolio_runtime;

-- P05-B3: age-bounded audit retention through a single no-argument maintenance
-- capability. The runtime role remains append-only on ordinary audit rows and
-- cannot choose a cutoff, row ID, table or delete condition. The database clock
-- establishes a 12-calendar-month UTC cutoff; each call is capped at 100
-- resolved alert references and 200 audit events. Active/acknowledged or
-- recently resolved alerts deliberately retain their evidence until eligible.
CREATE FUNCTION portfolio.prune_minimized_audit()
RETURNS TABLE(alerts_removed integer,events_removed integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
 cutoff timestamptz := ((pg_catalog.statement_timestamp() AT TIME ZONE 'UTC') - interval '12 months') AT TIME ZONE 'UTC';
BEGIN
 alerts_removed := 0;
 events_removed := 0;
 -- Single bounded maintenance pass across workers; no waits or arbitrary lock input.
 IF NOT pg_catalog.pg_try_advisory_xact_lock(85984216::bigint) THEN RETURN NEXT; RETURN; END IF;

 -- Retire only long-resolved security-alert references whose own source audit
 -- event is outside retention. Do not null a required FK or remove unresolved
 -- or recently resolved alert evidence. Other operational alerts are untouched.
 WITH candidates AS (
   SELECT a.id FROM portfolio.operational_alerts a
   JOIN portfolio.audit_events e ON e.event_id=a.source_event_id
   WHERE a.category='security' AND a.state='resolved'
     AND a.created_at<cutoff AND a.last_seen_at<cutoff AND a.resolved_at<cutoff
     AND e.occurred_at<cutoff
   ORDER BY e.occurred_at,a.id LIMIT 100
   FOR UPDATE OF a SKIP LOCKED
 )
 DELETE FROM portfolio.operational_alerts a USING candidates c
 WHERE a.id=c.id AND a.state='resolved'
   AND a.resolved_at<cutoff AND a.created_at<cutoff AND a.last_seen_at<cutoff;
 GET DIAGNOSTICS alerts_removed = ROW_COUNT;

 -- Every remaining reference (including a new, unresolved or recently resolved
 -- security alert) is protected. Keep the original FK and separate immutable
 -- retention ledger/tombstones; neither is modified by this maintenance.
 WITH candidates AS (
   SELECT e.event_id FROM portfolio.audit_events e
   WHERE e.occurred_at<cutoff AND NOT EXISTS(
     SELECT 1 FROM portfolio.operational_alerts a WHERE a.source_event_id=e.event_id
   )
   ORDER BY e.occurred_at,e.event_id LIMIT 200
   FOR UPDATE OF e SKIP LOCKED
 )
 DELETE FROM portfolio.audit_events e USING candidates c
 WHERE e.event_id=c.event_id AND e.occurred_at<cutoff AND NOT EXISTS(
   SELECT 1 FROM portfolio.operational_alerts a WHERE a.source_event_id=e.event_id
 );
 GET DIAGNOSTICS events_removed = ROW_COUNT;
 RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION portfolio.prune_minimized_audit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION portfolio.prune_minimized_audit() TO portfolio_runtime;
