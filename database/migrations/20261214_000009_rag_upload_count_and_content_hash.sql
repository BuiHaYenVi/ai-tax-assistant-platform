ALTER TABLE rag_legal_documents
  ADD COLUMN IF NOT EXISTS upload_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS content_hash VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_rag_legal_docs_content_hash
  ON rag_legal_documents (content_hash);
