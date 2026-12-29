-- Phase 2 Group B. Immutable, privately stored PDF metadata; no owner contact defaults.
CREATE TABLE portfolio.cv_documents (
 id uuid PRIMARY KEY,
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 180),
 mime_type text NOT NULL CHECK(mime_type='application/pdf'),
 byte_size int NOT NULL CHECK(byte_size BETWEEN 1 AND 15728640),
 content_hash text NOT NULL UNIQUE CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 pages int NOT NULL CHECK(pages BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cv_documents_created ON portfolio.cv_documents(created_at DESC);
REVOKE UPDATE,DELETE,TRUNCATE ON portfolio.cv_documents FROM portfolio_runtime;
