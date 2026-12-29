-- Phase 4 durable, isolated private communication queue. Existing owner mail unchanged.
CREATE TABLE portfolio.communication_outbox (
 id uuid PRIMARY KEY,
 dedup_key text NOT NULL UNIQUE CHECK(length(dedup_key) BETWEEN 1 AND 64),
 purpose text NOT NULL CHECK(purpose IN ('booking_verify','booking_status','booking_reminder','booking_manage','contact_verify','contact_reply','privacy_verify','privacy_status')),
 record_id uuid NOT NULL,
 record_version int CHECK(record_version IS NULL OR record_version>=0),
 payload_cipher text,
 payload_digest text NOT NULL CHECK(length(payload_digest)=64),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','accepted','failed','unknown')),
 disposition text NOT NULL DEFAULT 'pending' CHECK(disposition IN ('pending','local','gmail','stale','expired','withdrawn','manually_reconciled','provider_failed','provider_unknown','disabled')),
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 due_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 lease_id uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 sink_scrubbed_at timestamptz,
 CHECK ((lease_id IS NULL)=(lease_until IS NULL))
);
CREATE INDEX communication_due ON portfolio.communication_outbox(due_at,created_at) WHERE state='queued';
CREATE INDEX communication_record ON portfolio.communication_outbox(record_id,purpose);
CREATE TABLE portfolio.communication_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 communication_id uuid NOT NULL REFERENCES portfolio.communication_outbox(id),
 outcome text NOT NULL CHECK(outcome IN ('queued','accepted','failed','unknown','withdrawn','retry','reconciled')),
 mode text NOT NULL CHECK(mode IN ('local','gmail','manual','internal')),
 occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX communication_events_by_id ON portfolio.communication_events(communication_id,occurred_at);
REVOKE UPDATE,DELETE ON portfolio.communication_events FROM portfolio_runtime;
CREATE TABLE portfolio.communication_job_runs (
 slot timestamptz PRIMARY KEY,
 state text NOT NULL CHECK(state IN ('running','completed','failed')),
 lease_id uuid NOT NULL,
 lease_until timestamptz NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 processed int NOT NULL DEFAULT 0 CHECK(processed>=0)
);
REVOKE DELETE ON portfolio.communication_job_runs FROM portfolio_runtime;

CREATE TABLE portfolio.communication_runtime_health (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 mode text NOT NULL CHECK(mode IN ('local','gmail')),
 state text NOT NULL CHECK(state IN ('completed','failed')),
 checked_at timestamptz NOT NULL,
 processed int NOT NULL DEFAULT 0
);
REVOKE DELETE ON portfolio.communication_runtime_health FROM portfolio_runtime;
