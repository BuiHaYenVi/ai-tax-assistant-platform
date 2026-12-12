ALTER TABLE rag_legal_documents
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS effective_from_year SMALLINT,
  ADD COLUMN IF NOT EXISTS effective_to_year SMALLINT,
  ADD COLUMN IF NOT EXISTS replaced_document_codes TEXT[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_rag_legal_docs_active_years
  ON rag_legal_documents (is_active, effective_from_year, effective_to_year);
