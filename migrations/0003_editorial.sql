-- P01-C: private working content, append-only revisions, validated media.
CREATE TABLE portfolio.editorial_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL UNIQUE CHECK(kind='profile'),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','archived')),
 draft_revision_id uuid,
 published_revision_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.editorial_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL REFERENCES portfolio.editorial_records(id),
 sequence integer NOT NULL CHECK(sequence>0),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 restored_from uuid REFERENCES portfolio.editorial_revisions(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(record_id,sequence), UNIQUE(record_id,id)
);
ALTER TABLE portfolio.editorial_records ADD CONSTRAINT draft_same_record FOREIGN KEY (id,draft_revision_id) REFERENCES portfolio.editorial_revisions(record_id,id);
ALTER TABLE portfolio.editorial_records ADD CONSTRAINT published_same_record FOREIGN KEY (id,published_revision_id) REFERENCES portfolio.editorial_revisions(record_id,id);
CREATE TABLE portfolio.editorial_assets (
 id uuid PRIMARY KEY,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 140),
 kind text NOT NULL CHECK(kind IN ('portrait','brand')),
 rights text NOT NULL CHECK(length(rights) BETWEEN 1 AND 300),
 state text NOT NULL CHECK(state IN ('staging','validated','blocked','retired')),
 content_hash text CHECK(content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
 byte_size bigint CHECK(byte_size>0 AND byte_size<=10485760),
 width integer CHECK(width>0 AND width<=2400),
 height integer CHECK(height>0 AND height<=2400),
 mime_type text CHECK(mime_type='image/webp'),
 variants jsonb CHECK(variants IS NULL OR jsonb_typeof(variants)='object'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state<>'validated' OR (content_hash IS NOT NULL AND byte_size IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND variants IS NOT NULL))
);
CREATE TABLE portfolio.editorial_asset_references (
 revision_id uuid NOT NULL REFERENCES portfolio.editorial_revisions(id),
 asset_id uuid NOT NULL REFERENCES portfolio.editorial_assets(id),
 role text NOT NULL CHECK(role IN ('portrait')),
 PRIMARY KEY(revision_id,role)
);
CREATE INDEX editorial_asset_reference_asset ON portfolio.editorial_asset_references(asset_id);
CREATE TABLE portfolio.editorial_preview_receipts (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 record_id uuid NOT NULL REFERENCES portfolio.editorial_records(id),
 revision_id uuid NOT NULL REFERENCES portfolio.editorial_revisions(id),
 exact_version integer NOT NULL,
 session_scope_digest text NOT NULL CHECK(session_scope_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX editorial_preview_expiry ON portfolio.editorial_preview_receipts(expires_at);
CREATE TABLE portfolio.editorial_translation_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL REFERENCES portfolio.editorial_records(id),
 revision_id uuid NOT NULL REFERENCES portfolio.editorial_revisions(id),
 field_path text NOT NULL CHECK(length(field_path)<=60),
 from_locale text NOT NULL CHECK(from_locale IN ('en','fa')),
 source_hash text NOT NULL CHECK(source_hash ~ '^[0-9a-f]{64}$'),
 proposed_text text NOT NULL CHECK(length(proposed_text) BETWEEN 1 AND 8000),
 engine_label text NOT NULL CHECK(length(engine_label) BETWEEN 1 AND 80),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','applied','discarded')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '1 day',
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.editorial_revisions FROM portfolio_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.editorial_asset_references FROM portfolio_runtime;
