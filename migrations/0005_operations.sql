-- P01-D: safe last-observed health and significant, independently reviewable incidents.
CREATE TABLE portfolio.health_observations (
 provider text PRIMARY KEY CHECK(provider IN ('database','media','email','local_ai')),
 state text NOT NULL CHECK(state IN ('healthy','degraded','unavailable','unknown','disabled','local_only')),
 safe_code text NOT NULL CHECK(safe_code ~ '^[a-z][a-z0-9_]{0,79}$'),
 observed_at timestamptz NOT NULL DEFAULT now(),
 last_success_at timestamptz,
 CHECK(last_success_at IS NULL OR last_success_at<=observed_at)
);
CREATE TABLE portfolio.operational_alerts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 category text NOT NULL CHECK(category IN ('security','integration')),
 source_key text NOT NULL CHECK(length(source_key) BETWEEN 1 AND 120),
 provider text CHECK(provider IN ('database','media','email')),
 safe_code text NOT NULL CHECK(safe_code ~ '^[a-z][a-z0-9_]{0,79}$'),
 source_event_id uuid REFERENCES portfolio.audit_events(event_id),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','acknowledged','resolved')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 acknowledged_at timestamptz,
 resolved_at timestamptz,
 CHECK(last_seen_at>=created_at),
 CHECK((category='security' AND source_event_id IS NOT NULL AND provider IS NULL) OR (category='integration' AND provider IS NOT NULL AND source_event_id IS NULL)),
 CHECK((state='resolved')=(resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX operational_active_alert ON portfolio.operational_alerts(source_key) WHERE state<>'resolved';
CREATE UNIQUE INDEX operational_security_event ON portfolio.operational_alerts(source_event_id) WHERE source_event_id IS NOT NULL;
CREATE INDEX operational_alert_filters ON portfolio.operational_alerts(state,category,created_at DESC);
REVOKE DELETE,TRUNCATE ON portfolio.operational_alerts FROM portfolio_runtime;
