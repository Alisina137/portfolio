-- Cross-group retention follow-up; preserve the original applied migration ledger.
CREATE OR REPLACE FUNCTION portfolio.prune_minimized_audit()
RETURNS TABLE(alerts_removed integer,events_removed integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
 selected_alerts uuid[];
 cutoff timestamptz := ((pg_catalog.statement_timestamp() AT TIME ZONE 'UTC') - interval '12 months') AT TIME ZONE 'UTC';
BEGIN
 alerts_removed := 0;
 events_removed := 0;
 -- Single bounded maintenance pass across workers; no waits or arbitrary lock input.
 IF NOT pg_catalog.pg_try_advisory_xact_lock(85984216::bigint) THEN RETURN NEXT; RETURN; END IF;

 -- Retire only long-resolved security-alert references whose own source audit
 -- event is outside retention. Do not null a required FK or remove unresolved
 -- or recently resolved alert evidence. Other operational alerts are untouched.
 -- The Phase 5 backup incident notice ledger introduces another FK to an
 -- alert. Do not remove active, unsettled or recently recorded notice evidence.
 -- Lock only eligible long-resolved alerts first; then retire their old terminal
 -- notice links before removing the alert. No email or tombstone row is deleted.
 SELECT array_agg(s.id) INTO selected_alerts FROM (
   SELECT a.id FROM portfolio.operational_alerts a
   JOIN portfolio.audit_events e ON e.event_id=a.source_event_id
   WHERE a.category='security' AND a.state='resolved'
     AND a.created_at<cutoff AND a.last_seen_at<cutoff AND a.resolved_at<cutoff
     AND e.occurred_at<cutoff
     AND NOT EXISTS(SELECT 1 FROM portfolio.backup_alert_notices n
       JOIN portfolio.email_outbox m ON m.id=n.outbox_id WHERE n.alert_id=a.id
       AND (n.created_at>=cutoff OR m.state NOT IN ('accepted','failed') OR m.completed_at IS NULL OR m.completed_at>=cutoff))
   ORDER BY e.occurred_at,a.id LIMIT 100
   FOR UPDATE OF a SKIP LOCKED
 ) s;
 DELETE FROM portfolio.backup_alert_notices n WHERE n.alert_id=ANY(selected_alerts);
 DELETE FROM portfolio.operational_alerts a WHERE a.id=ANY(selected_alerts)
   AND a.state='resolved' AND a.resolved_at<cutoff AND a.created_at<cutoff AND a.last_seen_at<cutoff;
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
