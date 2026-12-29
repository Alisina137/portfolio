-- Consent-controlled, bounded aggregate analytics. No raw event or visitor store.
CREATE TABLE portfolio.analytics_config (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 policy_revision uuid REFERENCES portfolio.section_revisions(id),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 activated_at timestamptz,
 activation_environment text CHECK(activation_environment IN ('development','test','production')),
 CHECK((enabled AND policy_revision IS NOT NULL AND activated_at IS NOT NULL AND activation_environment IS NOT NULL)
       OR (NOT enabled AND policy_revision IS NULL AND activated_at IS NULL AND activation_environment IS NULL))
);
INSERT INTO portfolio.analytics_config(singleton) VALUES(true);
REVOKE INSERT,DELETE,TRUNCATE ON portfolio.analytics_config FROM portfolio_runtime;
CREATE TABLE portfolio.analytics_consent_grants (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 policy_revision uuid NOT NULL REFERENCES portfolio.section_revisions(id),
 config_version integer NOT NULL CHECK(config_version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '30 minutes')
);
CREATE INDEX analytics_grant_expiry ON portfolio.analytics_consent_grants(expires_at);
-- Short-lived random request receipt only: no event fields, IP, visitor ID, or grant relation.
CREATE TABLE portfolio.analytics_event_receipts (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL
);
CREATE INDEX analytics_receipt_expiry ON portfolio.analytics_event_receipts(expires_at);
-- Anonymous, coarse admission counter: a global limit only, not a network or identity bucket.
CREATE TABLE portfolio.analytics_rate_windows (
 kind text NOT NULL CHECK(kind IN ('consent','events')),
 window_at timestamptz NOT NULL,
 admitted integer NOT NULL CHECK(admitted>0),
 PRIMARY KEY(kind,window_at)
);
CREATE TABLE portfolio.analytics_aggregate_metrics (
 day date NOT NULL,
 locale text NOT NULL CHECK(locale IN ('en','fa')),
 surface text NOT NULL CHECK(surface IN ('home','project')),
 project_key text NOT NULL CHECK((surface='home' AND project_key='home') OR (surface='project' AND project_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$')),
 metric_type text NOT NULL CHECK(metric_type='page_view'),
 tally bigint NOT NULL CHECK(tally>0),
 PRIMARY KEY(day,locale,surface,project_key,metric_type)
);
-- Atomic policy publication/withdrawal disables future eligibility even if an old
-- revision ever returns. Draft-only edits leave an already reviewed policy intact.
CREATE FUNCTION portfolio.analytics_policy_changed() RETURNS trigger LANGUAGE plpgsql SET search_path=portfolio,pg_temp AS $$
BEGIN
 IF NEW.kind='policies' AND (OLD.published_revision_id IS DISTINCT FROM NEW.published_revision_id OR (OLD.state='published') IS DISTINCT FROM (NEW.state='published')) THEN
  UPDATE portfolio.analytics_config SET enabled=false,policy_revision=NULL,activated_at=NULL,activation_environment=NULL,version=version+1 WHERE singleton;
  UPDATE portfolio.analytics_consent_grants SET revoked_at=now() WHERE revoked_at IS NULL;
 END IF;
 RETURN NEW;
END
$$;
CREATE TRIGGER analytics_policy_changed AFTER UPDATE ON portfolio.section_records FOR EACH ROW EXECUTE FUNCTION portfolio.analytics_policy_changed();
