-- P04 A: single-owner availability, private guest bookings, exact dated holds.
CREATE TABLE portfolio.availability_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 enabled boolean NOT NULL DEFAULT false,
 horizon_days int NOT NULL DEFAULT 30 CHECK(horizon_days BETWEEN 1 AND 90),
 notice_hours int NOT NULL DEFAULT 24 CHECK(notice_hours BETWEEN 2 AND 168),
 buffer_min int NOT NULL DEFAULT 15 CHECK(buffer_min BETWEEN 0 AND 120),
 max_daily int NOT NULL DEFAULT 3 CHECK(max_daily BETWEEN 1 AND 20),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO portfolio.availability_policy(singleton) VALUES(true);
CREATE TABLE portfolio.weekly_windows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), weekday int NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 local_start int NOT NULL CHECK(local_start BETWEEN 0 AND 1439),local_end int NOT NULL CHECK(local_end BETWEEN 1 AND 1440 AND local_end>local_start),
 modes text[] NOT NULL CHECK(cardinality(modes) BETWEEN 1 AND 2 AND modes<@ARRAY['online','in_person']::text[])
);
CREATE TABLE portfolio.date_exceptions (
 local_date date PRIMARY KEY, windows jsonb NOT NULL CHECK(jsonb_typeof(windows)='array' AND octet_length(windows::text)<=12000),
 private_reason text NOT NULL DEFAULT '' CHECK(length(private_reason)<=300),version int NOT NULL CHECK(version>0)
);
CREATE TABLE portfolio.availability_history (
 version int PRIMARY KEY, snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.consultations (
 id uuid PRIMARY KEY, email_digest text CHECK(email_digest IS NULL OR email_digest ~ '^[a-f0-9]{64}$'),private_cipher text,meeting_cipher text,
 locale text NOT NULL CHECK(locale IN ('en','fa')),timezone text NOT NULL CHECK(length(timezone)<=80),
 mode text NOT NULL CHECK(mode IN ('online','in_person')), start_at timestamptz NOT NULL,end_at timestamptz NOT NULL CHECK(end_at=start_at+interval '30 minutes'),
 state text NOT NULL DEFAULT 'unverified' CHECK(state IN ('unverified','pending','confirmed','declined','expired','cancelled','completed','no_show','conflict','purged')),
 version int NOT NULL DEFAULT 1 CHECK(version>0),availability_version int NOT NULL CHECK(availability_version>=0),
 verified_at timestamptz,hold_expires timestamptz,confirmed_at timestamptz,closed_at timestamptz,retention_due timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((state='purged' AND private_cipher IS NULL AND email_digest IS NULL AND meeting_cipher IS NULL) OR (state<>'purged' AND private_cipher IS NOT NULL AND email_digest IS NOT NULL)),
 CHECK((state='pending')=(hold_expires IS NOT NULL))
);
CREATE INDEX consultation_email_rate ON portfolio.consultations(email_digest,created_at);
CREATE INDEX consultation_desk ON portfolio.consultations(state,start_at);
CREATE INDEX consultation_retention ON portfolio.consultations(retention_due) WHERE retention_due IS NOT NULL;
CREATE TABLE portfolio.consultation_proposals (
 id uuid PRIMARY KEY,booking_id uuid NOT NULL REFERENCES portfolio.consultations(id),actor text NOT NULL CHECK(actor IN ('guest','owner')),
 original_version int NOT NULL CHECK(original_version>0),start_at timestamptz NOT NULL,end_at timestamptz NOT NULL CHECK(end_at=start_at+interval '30 minutes'),
 expires_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('held','accepted','declined','expired','withdrawn','superseded')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_active_proposal ON portfolio.consultation_proposals(booking_id) WHERE state='held';
CREATE TABLE portfolio.consultation_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES portfolio.consultations(id),
 proposal_id uuid REFERENCES portfolio.consultation_proposals(id), local_date date NOT NULL,
 start_at timestamptz NOT NULL,end_at timestamptz NOT NULL CHECK(end_at=start_at+interval '30 minutes'),
 block_end timestamptz NOT NULL CHECK(block_end>=end_at AND block_end<=end_at+interval '120 minutes'),
 state text NOT NULL CHECK(state IN ('held','confirmed','released')),expires_at timestamptz,
 CHECK((state='held')=(expires_at IS NOT NULL)),
 EXCLUDE USING gist (tstzrange(start_at,block_end,'[)') WITH &&) WHERE (state IN ('held','confirmed'))
);
CREATE UNIQUE INDEX booking_active_original ON portfolio.consultation_reservations(booking_id) WHERE proposal_id IS NULL AND state IN ('held','confirmed');
CREATE UNIQUE INDEX booking_proposal_reservation ON portfolio.consultation_reservations(proposal_id) WHERE proposal_id IS NOT NULL AND state IN ('held','confirmed');
CREATE INDEX reservation_capacity ON portfolio.consultation_reservations(local_date,state,expires_at);
CREATE TABLE portfolio.booking_capabilities (
 digest text PRIMARY KEY CHECK(digest ~ '^[a-f0-9]{64}$'), booking_id uuid NOT NULL REFERENCES portfolio.consultations(id),
 email_digest text NOT NULL CHECK(email_digest ~ '^[a-f0-9]{64}$'),purpose text NOT NULL CHECK(purpose IN ('verify','manage','grant','draft')),
 version int NOT NULL CHECK(version>0), expires_at timestamptz NOT NULL,consumed_at timestamptz,revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_capability_scope ON portfolio.booking_capabilities(booking_id,purpose,expires_at);
CREATE TABLE portfolio.booking_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES portfolio.consultations(id),
 version int NOT NULL,action text NOT NULL CHECK(length(action)<=60),actor text NOT NULL CHECK(actor IN ('guest','owner','system')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_events_detail ON portfolio.booking_events(booking_id,created_at);
CREATE TABLE portfolio.booking_rate (
 scope text NOT NULL,subject_digest text NOT NULL CHECK(subject_digest ~ '^[a-f0-9]{64}$'),window_start timestamptz NOT NULL,
 counter int NOT NULL CHECK(counter>0),expires_at timestamptz NOT NULL,PRIMARY KEY(scope,subject_digest,window_start)
);
REVOKE INSERT,DELETE,TRUNCATE ON portfolio.availability_policy FROM portfolio_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.availability_history,portfolio.booking_events FROM portfolio_runtime;
REVOKE DELETE,TRUNCATE ON portfolio.consultations,portfolio.consultation_reservations,portfolio.consultation_proposals FROM portfolio_runtime;
