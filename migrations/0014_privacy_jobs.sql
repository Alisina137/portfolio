CREATE TABLE portfolio.privacy_requests (
 id uuid PRIMARY KEY,
 email_digest text NOT NULL CHECK(length(email_digest)=64),
 private_cipher text,
 request_kind text NOT NULL CHECK(request_kind IN ('access','correction','delete')),
 locale text NOT NULL CHECK(locale IN ('en','fa')),
 state text NOT NULL DEFAULT 'unverified' CHECK(state IN ('unverified','verified','closed','expired')),
 token_digest text UNIQUE CHECK(token_digest IS NULL OR length(token_digest)=64),
 token_expires_at timestamptz NOT NULL,
 verified_at timestamptz,
 closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 version int NOT NULL DEFAULT 1
);
CREATE INDEX privacy_requests_owner ON portfolio.privacy_requests(state,created_at);
CREATE TABLE portfolio.privacy_rate (
 subject_digest text NOT NULL,
 window_at timestamptz NOT NULL,
 count int NOT NULL CHECK(count>0),
 PRIMARY KEY(subject_digest,window_at)
);
CREATE TABLE portfolio.retention_ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL,
 record_kind text NOT NULL CHECK(record_kind IN ('consultation','contact','privacy_request')),
 action text NOT NULL CHECK(action IN ('extend','purge','expired_unverified')),
 effective_until timestamptz,
 reason_digest text CHECK(reason_digest IS NULL OR length(reason_digest)=64),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((action='extend')=(effective_until IS NOT NULL))
);
CREATE INDEX retention_history ON portfolio.retention_ledger(record_id,record_kind,created_at);
CREATE UNIQUE INDEX retention_tombstone ON portfolio.retention_ledger(record_id,record_kind) WHERE action IN ('purge','expired_unverified');
REVOKE UPDATE,DELETE ON portfolio.retention_ledger FROM portfolio_runtime;
