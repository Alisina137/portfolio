-- Preserve historical 30-minute appointments and reservations. New bookings
-- use 60 minutes. Do not rewrite any existing timestamps.
DO $$
DECLARE t text; c record; n integer;
BEGIN
 FOREACH t IN ARRAY ARRAY['consultations','consultation_proposals','consultation_reservations'] LOOP
  n:=0;
  FOR c IN SELECT conname FROM pg_constraint
   WHERE conrelid=format('portfolio.%I',t)::regclass AND contype='c'
     AND pg_get_constraintdef(oid) LIKE '%00:30:00%'
  LOOP
   EXECUTE format('ALTER TABLE portfolio.%I DROP CONSTRAINT %I',t,c.conname);
   n:=n+1;
  END LOOP;
  IF n<>1 THEN RAISE EXCEPTION 'Unexpected duration constraint count for %: %',t,n; END IF;
  EXECUTE format('ALTER TABLE portfolio.%I ADD CONSTRAINT %I CHECK (end_at=start_at+interval ''30 minutes'' OR end_at=start_at+interval ''60 minutes'')',t,t||'_supported_duration');
 END LOOP;
END $$;
