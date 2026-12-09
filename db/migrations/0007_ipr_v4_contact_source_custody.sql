-- HBCE IPR V4-006
-- CANDIDATE / NOT AUTHORIZED FOR PRODUCTION
-- Add source custody without changing existing identity records.

BEGIN;

ALTER TABLE hbce_private_artifacts
  DROP CONSTRAINT hbce_private_artifacts_kind_valid;

ALTER TABLE hbce_private_artifacts
  ADD CONSTRAINT hbce_private_artifacts_kind_valid
  CHECK (
    artifact_kind IN (
      'IDENTITY_DOCUMENT',
      'FISCAL_DOCUMENT',
      'PHOTO_EVIDENCE',
      'VIDEO_LIVENESS_EVIDENCE',
      'PHASE_CERTIFICATE',
      'OPERATIONAL_CERTIFICATE',
      'IPR_PDF',
      'IPR_V4_CONTACT_SOURCE'
    )
  );

ALTER TABLE hbce_private_artifacts
  ADD CONSTRAINT hbce_ipr_v4_contact_source_shape
  CHECK (
    artifact_kind <> 'IPR_V4_CONTACT_SOURCE'
    OR (
      sha256 ~ '^[0-9a-f]{64}$'
      AND mime_type = 'application/json'
      AND size_bytes BETWEEN 1 AND 4096
    )
  );

CREATE UNIQUE INDEX hbce_ipr_v4_contact_source_unique
  ON hbce_private_artifacts (
    onboarding_id,
    subject_id,
    sha256
  )
  WHERE artifact_kind = 'IPR_V4_CONTACT_SOURCE';

COMMIT;
