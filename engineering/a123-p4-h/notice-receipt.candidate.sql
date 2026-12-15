-- CANDIDATE ONLY. Apply to an isolated synthetic test database after review.
-- Historical records remain NULL and cannot be treated as versioned receipts.
BEGIN;
ALTER TABLE hbce_onboarding_start_requests
  ADD COLUMN notice_version text,
  ADD COLUMN notice_sha256 text,
  ADD COLUMN notice_accepted_at timestamptz,
  ADD CONSTRAINT hbce_start_notice_receipt_complete CHECK (
    (notice_version IS NULL AND notice_sha256 IS NULL AND notice_accepted_at IS NULL)
    OR
    (notice_version IS NOT NULL AND notice_sha256 IS NOT NULL AND notice_accepted_at IS NOT NULL
      AND length(notice_version) > 0 AND notice_sha256 ~ '^[0-9a-f]{64}$'
      AND notice_accepted_at = created_at)
  );
COMMIT;
