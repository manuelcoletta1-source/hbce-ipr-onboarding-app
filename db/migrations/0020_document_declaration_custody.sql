ALTER TABLE public.hbce_document_acquisitions
  ADD COLUMN declaration_ciphertext text,
  ADD COLUMN declaration_sha256 text,
  ADD CONSTRAINT document_declaration_pair_check
  CHECK (
    (
      declaration_ciphertext IS NULL
      AND declaration_sha256 IS NULL
    )
    OR (
      declaration_ciphertext IS NOT NULL
      AND declaration_sha256 IS NOT NULL
      AND declaration_sha256 ~ '^[0-9a-f]{64}$'
    )
  );
