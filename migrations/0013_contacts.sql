-- P04 B: isolated verified contact inbox, encrypted private content, scoped tokens and reviewed replies.
CREATE TABLE portfolio.contact_submissions (
 id uuid PRIMARY KEY,
 client_digest text NOT NULL UNIQUE CHECK(client_digest ~ '^[0-9a-f]{64}$'),
 email_digest text NOT NULL CHECK(email_digest ~ '^[0-9a-f]{64}$'),
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[0-9a-f]{64}$'),
 payload_cipher text NOT NULL,
 search_terms text[] NOT NULL DEFAULT '{}'::text[],
 locale text NOT NULL CHECK(locale IN ('en','fa')),
 state text NOT NULL DEFAULT 'unverified' CHECK(state IN ('unverified','unread','read','awaiting','replied','archived')),
 is_unread boolean NOT NULL DEFAULT false,
 archived_from text CHECK(archived_from IN ('unread','read','awaiting','replied')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 last_verification_at timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz,
 reply_draft_cipher text,
 CHECK((verified_at IS NULL)=(state='unverified')),
 CHECK((archived_from IS NOT NULL)=(state='archived')),
 CHECK(verified_at IS NOT NULL OR (NOT is_unread AND closed_at IS NULL AND reply_draft_cipher IS NULL))
);
CREATE INDEX contact_active_list ON portfolio.contact_submissions(verified_at DESC,id DESC) WHERE verified_at IS NOT NULL;
CREATE INDEX contact_unread_idx ON portfolio.contact_submissions(verified_at DESC) WHERE verified_at IS NOT NULL AND is_unread AND state<>'archived';
CREATE INDEX contact_search_idx ON portfolio.contact_submissions USING gin(search_terms);
CREATE INDEX contact_retention_idx ON portfolio.contact_submissions(closed_at) WHERE closed_at IS NOT NULL;
CREATE INDEX contact_expiry_idx ON portfolio.contact_submissions(expires_at) WHERE verified_at IS NULL;
CREATE TABLE portfolio.contact_capabilities(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 contact_id uuid NOT NULL REFERENCES portfolio.contact_submissions(id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK(purpose='contact_verify'),
 contact_version integer NOT NULL,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_capability_record ON portfolio.contact_capabilities(contact_id,created_at DESC);
CREATE TABLE portfolio.contact_rate_buckets (
 bucket text PRIMARY KEY CHECK(bucket ~ '^[0-9a-f]{64}$'),
 window_started timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL CHECK(attempts>=0)
);
CREATE TABLE portfolio.contact_reply_reviews (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 contact_id uuid NOT NULL REFERENCES portfolio.contact_submissions(id) ON DELETE CASCADE,
 exact_version integer NOT NULL,
 session_digest text NOT NULL CHECK(session_digest ~ '^[0-9a-f]{64}$'),
 draft_digest text NOT NULL CHECK(draft_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX contact_review_expiry ON portfolio.contact_reply_reviews(expires_at);
CREATE TABLE portfolio.message_replies (
 id uuid PRIMARY KEY,
 contact_id uuid NOT NULL REFERENCES portfolio.contact_submissions(id) ON DELETE CASCADE,
 contact_version integer NOT NULL,
 payload_cipher text NOT NULL,
 outbox_id uuid NOT NULL UNIQUE REFERENCES portfolio.communication_outbox(id),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','accepted','failed','unknown')),
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 UNIQUE(contact_id,contact_version)
);
CREATE INDEX contact_reply_history ON portfolio.message_replies(contact_id,created_at DESC,id DESC);
CREATE FUNCTION portfolio.protect_verified_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.verified_at IS NOT NULL AND (OLD.verified_at IS DISTINCT FROM NEW.verified_at OR OLD.payload_cipher IS DISTINCT FROM NEW.payload_cipher OR OLD.email_digest IS DISTINCT FROM NEW.email_digest OR OLD.payload_digest IS DISTINCT FROM NEW.payload_digest OR OLD.client_digest IS DISTINCT FROM NEW.client_digest OR OLD.locale IS DISTINCT FROM NEW.locale) THEN
  RAISE EXCEPTION 'Verified correspondence is immutable';
 END IF;
 IF OLD.closed_at IS NOT NULL AND OLD.closed_at IS DISTINCT FROM NEW.closed_at THEN
  RAISE EXCEPTION 'Closure clock is immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contact_verified_immutable BEFORE UPDATE ON portfolio.contact_submissions FOR EACH ROW EXECUTE FUNCTION portfolio.protect_verified_contact();
ALTER TABLE portfolio.message_replies ADD CONSTRAINT message_reply_version_positive CHECK(contact_version>0);
REVOKE TRUNCATE ON portfolio.contact_submissions,portfolio.contact_capabilities,portfolio.contact_rate_buckets,portfolio.contact_reply_reviews,portfolio.message_replies FROM portfolio_runtime;
