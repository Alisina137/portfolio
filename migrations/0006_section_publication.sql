-- Phase 2: immutable content sections and bilingual publication snapshots.
-- No legacy data is imported, and no existing profile or owner row is changed.
CREATE TABLE portfolio.section_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL UNIQUE CHECK(kind IN ('skills','experience','services','cv','contact','layout','appearance','seo','policies')),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','archived')),
 draft_revision_id uuid,
 published_revision_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.section_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL REFERENCES portfolio.section_records(id),
 sequence integer NOT NULL CHECK(sequence>0),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object' AND octet_length(content::text)<=1048576),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 restored_from uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(record_id,sequence), UNIQUE(record_id,id),
 FOREIGN KEY(record_id,restored_from) REFERENCES portfolio.section_revisions(record_id,id)
);
ALTER TABLE portfolio.section_records ADD CONSTRAINT section_draft_same_record FOREIGN KEY(id,draft_revision_id) REFERENCES portfolio.section_revisions(record_id,id);
ALTER TABLE portfolio.section_records ADD CONSTRAINT section_publication_same_record FOREIGN KEY(id,published_revision_id) REFERENCES portfolio.section_revisions(record_id,id);
CREATE TABLE portfolio.section_preview_receipts(
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 record_id uuid NOT NULL REFERENCES portfolio.section_records(id),
 revision_id uuid NOT NULL,
 exact_version integer NOT NULL CHECK(exact_version>0),
 session_scope_digest text NOT NULL CHECK(session_scope_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 FOREIGN KEY(record_id,revision_id) REFERENCES portfolio.section_revisions(record_id,id)
);
CREATE INDEX section_preview_expiry ON portfolio.section_preview_receipts(expires_at);
CREATE TABLE portfolio.section_public_snapshots(
 kind text NOT NULL REFERENCES portfolio.section_records(kind),
 locale text NOT NULL CHECK(locale IN ('en','fa')),
 projection jsonb CHECK(projection IS NULL OR jsonb_typeof(projection)='object'),
 generation bigint NOT NULL CHECK(generation>0),
 published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kind,locale)
);
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.section_revisions FROM portfolio_runtime;
REVOKE DELETE,TRUNCATE ON portfolio.section_records,portfolio.section_public_snapshots FROM portfolio_runtime;
CREATE TABLE portfolio.section_asset_references(
 revision_id uuid NOT NULL REFERENCES portfolio.section_revisions(id),
 asset_id uuid NOT NULL REFERENCES portfolio.editorial_assets(id),
 role text NOT NULL CHECK(role ~ '^[a-z][a-z0-9_.-]{0,79}$'),
 PRIMARY KEY(revision_id,asset_id,role)
);
CREATE INDEX section_asset_reference_asset ON portfolio.section_asset_references(asset_id);
CREATE TABLE portfolio.section_public_media_paths(
 kind text NOT NULL,
 locale text NOT NULL,
 path text NOT NULL CHECK(path ~ '^/api/public/media/[0-9a-f-]{36}/[0-9a-f]{64}(/(480|960|1600))?$'),
 asset_id uuid NOT NULL REFERENCES portfolio.editorial_assets(id),
 PRIMARY KEY(kind,locale,path),
 FOREIGN KEY(kind,locale) REFERENCES portfolio.section_public_snapshots(kind,locale)
);
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.section_asset_references FROM portfolio_runtime;
