-- P03-C: project media classification, review-bound curation, isolated public metadata receipts.
ALTER TABLE portfolio.editorial_assets DROP CONSTRAINT editorial_assets_classification_check;
ALTER TABLE portfolio.editorial_assets ADD CONSTRAINT editorial_assets_classification_check CHECK(classification IN ('portrait_photo','concept_illustration','reviewed_still','project_screenshot','project_diagram','project_cover'));

CREATE FUNCTION portfolio.valid_project_curation(flagship uuid,featured uuid[],ordered uuid[]) RETURNS boolean
 LANGUAGE sql IMMUTABLE
 AS $$
 SELECT
  cardinality(featured)<=100 AND cardinality(ordered)<=1000 AND
  array_position(featured,NULL) IS NULL AND array_position(ordered,NULL) IS NULL AND
  cardinality(featured)=(SELECT count(DISTINCT x) FROM unnest(featured) AS x) AND
  cardinality(ordered)=(SELECT count(DISTINCT x) FROM unnest(ordered) AS x) AND
  NOT(featured && ordered) AND (flagship IS NULL OR (NOT(flagship=ANY(featured)) AND NOT(flagship=ANY(ordered))))
 $$;

CREATE TABLE portfolio.project_curation(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 draft_flagship_id uuid REFERENCES portfolio.project_records(id),
 draft_featured_ids uuid[] NOT NULL DEFAULT '{}',
 draft_ordered_ids uuid[] NOT NULL DEFAULT '{}',
 published_flagship_id uuid REFERENCES portfolio.project_records(id),
 published_featured_ids uuid[] NOT NULL DEFAULT '{}',
 published_ordered_ids uuid[] NOT NULL DEFAULT '{}',
 published_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(portfolio.valid_project_curation(draft_flagship_id,draft_featured_ids,draft_ordered_ids)),
 CHECK(portfolio.valid_project_curation(published_flagship_id,published_featured_ids,published_ordered_ids))
);
INSERT INTO portfolio.project_curation(singleton,draft_ordered_ids,published_ordered_ids)
 SELECT true, coalesce(array_agg(id ORDER BY id),'{}'::uuid[]), coalesce(array_agg(id ORDER BY id),'{}'::uuid[])
 FROM portfolio.project_records WHERE state='published' AND published_revision_id IS NOT NULL;

-- Any eligible set change is reflected in both working and published ordering.
-- Project publication/withdrawal holds publication_generation before this trigger.
CREATE FUNCTION portfolio.sync_project_curation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE was_eligible boolean; now_eligible boolean;
BEGIN
 was_eligible := OLD.state='published' AND OLD.published_revision_id IS NOT NULL;
 now_eligible := NEW.state='published' AND NEW.published_revision_id IS NOT NULL;
 IF was_eligible=now_eligible THEN
  -- Republishing a project changes the exact content of the curation preview.
  IF now_eligible AND OLD.published_revision_id IS DISTINCT FROM NEW.published_revision_id THEN
   UPDATE portfolio.project_curation SET version=version+1,updated_at=now() WHERE singleton;
  END IF;
  RETURN NEW;
 END IF;
 UPDATE portfolio.project_curation SET
   draft_flagship_id=CASE WHEN draft_flagship_id=NEW.id THEN NULL ELSE draft_flagship_id END,
   draft_featured_ids=array_remove(draft_featured_ids,NEW.id),
   draft_ordered_ids=array_remove(draft_ordered_ids,NEW.id)||CASE WHEN now_eligible THEN ARRAY[NEW.id] ELSE '{}'::uuid[] END,
   published_flagship_id=CASE WHEN published_flagship_id=NEW.id THEN NULL ELSE published_flagship_id END,
   published_featured_ids=array_remove(published_featured_ids,NEW.id),
   published_ordered_ids=array_remove(published_ordered_ids,NEW.id)||CASE WHEN now_eligible THEN ARRAY[NEW.id] ELSE '{}'::uuid[] END,
   version=version+1,updated_at=now()
 WHERE singleton;
 RETURN NEW;
END
$$;
CREATE TRIGGER project_curation_eligibility AFTER UPDATE OF state,published_revision_id ON portfolio.project_records
 FOR EACH ROW EXECUTE FUNCTION portfolio.sync_project_curation();

CREATE TABLE portfolio.project_curation_receipts(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 exact_version integer NOT NULL CHECK(exact_version>=0),
 draft_digest text NOT NULL CHECK(draft_digest ~ '^[0-9a-f]{64}$'),
 session_scope_digest text NOT NULL CHECK(session_scope_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX project_curation_receipts_expiry ON portfolio.project_curation_receipts(expires_at);
CREATE TABLE portfolio.project_import_receipts(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 session_scope_digest text NOT NULL CHECK(session_scope_digest ~ '^[0-9a-f]{64}$'),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object' AND octet_length(metadata::text)<=65536),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX project_import_receipts_expiry ON portfolio.project_import_receipts(expires_at);
REVOKE INSERT,DELETE,TRUNCATE ON portfolio.project_curation FROM portfolio_runtime;
REVOKE TRUNCATE ON portfolio.project_curation_receipts,portfolio.project_import_receipts FROM portfolio_runtime;
