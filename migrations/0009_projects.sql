-- Phase 3 Group A: project-specific immutable revisions and exact, bilingual publication.
-- Existing editorial image storage is reused with a distinct project classification.
ALTER TABLE portfolio.editorial_assets DROP CONSTRAINT editorial_assets_kind_check;
ALTER TABLE portfolio.editorial_assets ADD CONSTRAINT editorial_assets_kind_check CHECK(kind IN ('portrait','brand','project'));
CREATE TABLE portfolio.project_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','archived')),
 draft_revision_id uuid,
 published_revision_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((state='published')=(published_revision_id IS NOT NULL))
);
CREATE TABLE portfolio.project_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL REFERENCES portfolio.project_records(id),
 sequence integer NOT NULL CHECK(sequence>0),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object' AND octet_length(content::text)<=1048576),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 restored_from uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(record_id,sequence), UNIQUE(record_id,id),
 FOREIGN KEY(record_id,restored_from) REFERENCES portfolio.project_revisions(record_id,id)
);
ALTER TABLE portfolio.project_records ADD CONSTRAINT project_draft_same_record FOREIGN KEY(id,draft_revision_id) REFERENCES portfolio.project_revisions(record_id,id);
ALTER TABLE portfolio.project_records ADD CONSTRAINT project_publication_same_record FOREIGN KEY(id,published_revision_id) REFERENCES portfolio.project_revisions(record_id,id);
CREATE TABLE portfolio.project_asset_references(
 revision_id uuid NOT NULL REFERENCES portfolio.project_revisions(id),
 asset_id uuid NOT NULL REFERENCES portfolio.editorial_assets(id),
 role text NOT NULL CHECK(role ~ '^[a-z][a-z0-9_.-]{0,79}$'),
 PRIMARY KEY(revision_id,role)
);
CREATE INDEX project_asset_reference_asset ON portfolio.project_asset_references(asset_id);
CREATE TABLE portfolio.project_preview_receipts(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 record_id uuid NOT NULL REFERENCES portfolio.project_records(id),
 revision_id uuid NOT NULL,
 exact_version integer NOT NULL CHECK(exact_version>0),
 session_scope_digest text NOT NULL CHECK(session_scope_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 FOREIGN KEY(record_id,revision_id) REFERENCES portfolio.project_revisions(record_id,id)
);
CREATE INDEX project_preview_expiry ON portfolio.project_preview_receipts(expires_at);
-- Every previously published slug is reserved by its original project, even
-- when archived. Historical paths resolve only to a currently published project.
CREATE TABLE portfolio.project_slug_aliases (
 slug text PRIMARY KEY CHECK(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug)<=120),
 project_id uuid NOT NULL REFERENCES portfolio.project_records(id),
 UNIQUE(project_id,slug)
);
CREATE TABLE portfolio.project_public_snapshots (
 project_id uuid NOT NULL REFERENCES portfolio.project_records(id),
 locale text NOT NULL CHECK(locale IN ('en','fa')),
 slug text NOT NULL,
 projection jsonb CHECK(projection IS NULL OR jsonb_typeof(projection)='object'),
 generation bigint NOT NULL CHECK(generation>0),
 published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,locale), UNIQUE(locale,slug),
 FOREIGN KEY(project_id,slug) REFERENCES portfolio.project_slug_aliases(project_id,slug)
);
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.project_revisions,portfolio.project_asset_references,portfolio.project_slug_aliases FROM portfolio_runtime;
REVOKE DELETE,TRUNCATE ON portfolio.project_records,portfolio.project_public_snapshots FROM portfolio_runtime;
