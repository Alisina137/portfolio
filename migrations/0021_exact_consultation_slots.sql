-- Hourly consultations reserve the selected interval only. Keep historical
-- block_end values for audit; the exclusion constraint now uses actual end_at.
DO $$
DECLARE c record; n integer := 0;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint
   WHERE conrelid='portfolio.consultation_reservations'::regclass AND contype='x'
 LOOP
  EXECUTE format('ALTER TABLE portfolio.consultation_reservations DROP CONSTRAINT %I',c.conname);
  n:=n+1;
 END LOOP;
 IF n<>1 THEN RAISE EXCEPTION 'Unexpected reservation exclusion constraint count: %',n; END IF;
END $$;
ALTER TABLE portfolio.consultation_reservations ADD CONSTRAINT consultation_reservations_exact_time
 EXCLUDE USING gist (tstzrange(start_at,end_at,'[)') WITH &&) WHERE (state IN ('held','confirmed'));
ALTER TABLE portfolio.availability_policy ALTER COLUMN buffer_min SET DEFAULT 0;
-- Invalidate stale owner forms and record the new policy without changing
-- any appointment, hold, or owner-selected daily limit.
WITH changed AS (
 UPDATE portfolio.availability_policy SET buffer_min=0,version=CASE WHEN version=0 THEN 0 ELSE version+1 END,updated_at=now()
 WHERE singleton AND buffer_min<>0 RETURNING *
)
INSERT INTO portfolio.availability_history(version,snapshot)
SELECT p.version,jsonb_build_object(
 'version',p.version,'enabled',p.enabled,'horizonDays',p.horizon_days,
 'noticeHours',p.notice_hours,'bufferMin',p.buffer_min,'maxDaily',p.max_daily,
 'weekly',coalesce((SELECT jsonb_agg(jsonb_build_object('weekday',w.weekday,
  'window',jsonb_build_object('start',w.local_start,'end',w.local_end,'modes',w.modes))
  ORDER BY w.weekday,w.local_start) FROM portfolio.weekly_windows w),'[]'::jsonb),
 'exceptions',coalesce((SELECT jsonb_agg(jsonb_build_object('date',e.local_date::text,
  'windows',e.windows,'reason',e.private_reason) ORDER BY e.local_date)
  FROM portfolio.date_exceptions e),'[]'::jsonb)
) FROM changed p WHERE p.version>0;
