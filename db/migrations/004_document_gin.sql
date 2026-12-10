-- Native GIN compresses repeated term postings instead of storing a row per document/gram.
-- No optional PostgreSQL extensions are required. Seed/index-documents fills this derived index.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS search_terms text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS documents_search_terms_gin ON documents USING gin(search_terms);
DROP TABLE IF EXISTS document_search_terms;
