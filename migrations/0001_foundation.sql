-- Stage 10 P01-A3. The migration owner is separate from the runtime account.
-- Schema is created by the development bootstrap; production provisioning is explicit Code 7 only.
CREATE TABLE portfolio.portfolio_environment (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  environment_kind text NOT NULL CHECK (environment_kind IN ('development','test','production')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.publication_generation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  generation bigint NOT NULL DEFAULT 0 CHECK(generation >= 0)
);
INSERT INTO portfolio.publication_generation(singleton,generation) VALUES(true,0);
CREATE TABLE portfolio.public_snapshots (
  locale text PRIMARY KEY CHECK(locale IN ('en','fa')),
  schema_version smallint NOT NULL CHECK(schema_version=1),
  generation bigint NOT NULL CHECK(generation>0),
  profile jsonb,
  published_at timestamptz NOT NULL,
  CHECK (profile IS NULL OR jsonb_typeof(profile)='object')
);
CREATE TABLE portfolio.idempotency_records (
  operation_scope text NOT NULL CHECK(length(operation_scope) BETWEEN 1 AND 120),
  operation_key_digest text NOT NULL CHECK(operation_key_digest ~ '^[0-9a-f]{64}$'),
  request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
  result_code text CHECK(length(result_code)<=80),
  result_reference uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY(operation_scope, operation_key_digest),
  CHECK(expires_at>created_at)
);
CREATE INDEX idempotency_expiry ON portfolio.idempotency_records(expires_at);
CREATE TABLE portfolio.rate_buckets (
  scope text NOT NULL CHECK(length(scope) BETWEEN 1 AND 80),
  subject_digest text NOT NULL CHECK(subject_digest ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL,
  counter integer NOT NULL DEFAULT 0 CHECK(counter>=0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY(scope,subject_digest,window_start),
  CHECK(expires_at>window_start)
);
CREATE INDEX rate_bucket_expiry ON portfolio.rate_buckets(expires_at);
CREATE TABLE portfolio.audit_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_scope text NOT NULL CHECK(actor_scope IN ('owner','service','guest','restricted')),
  action text NOT NULL CHECK(action ~ '^[a-z][a-z0-9_.-]{0,79}$'),
  subject_reference uuid,
  result_code text NOT NULL CHECK(result_code ~ '^[a-z][a-z0-9_.-]{0,79}$'),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_event_time ON portfolio.audit_events(occurred_at DESC);
CREATE INDEX audit_event_action ON portfolio.audit_events(action,occurred_at DESC);
-- Runtime may not alter environment marker or modify immutable audit history.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON portfolio.portfolio_environment FROM portfolio_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.audit_events FROM portfolio_runtime;
