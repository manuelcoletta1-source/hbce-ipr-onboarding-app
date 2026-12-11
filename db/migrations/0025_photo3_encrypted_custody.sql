BEGIN;

ALTER TABLE hbce_photo3_acquisitions
  DROP CONSTRAINT hbce_photo3_protocol_valid,
  ADD CONSTRAINT hbce_photo3_protocol_valid
    CHECK (protocol_version IN (
      'HBCE-PHOTO3-v1.0',
      'HBCE-PHOTO3-v2.0'
    ));

ALTER TABLE hbce_photo3_upload_intents
  ADD COLUMN custody_key_id text,
  ADD COLUMN original_mime_type text,
  DROP CONSTRAINT hbce_photo3_intent_mime_valid,
  DROP CONSTRAINT hbce_photo3_intent_size_valid,
  ADD CONSTRAINT hbce_photo3_intent_profile_valid
  CHECK (
    (
      mime_type IN ('image/jpeg','image/png')
      AND size_bytes BETWEEN 1 AND 1048576
      AND custody_key_id IS NULL
      AND original_mime_type IS NULL
    )
    OR
    (
      mime_type = 'application/octet-stream'
      AND size_bytes BETWEEN 39 AND 1048614
      AND custody_key_id IS NOT NULL
      AND custody_key_id ~ '^[A-Za-z0-9._:-]{1,160}$'
      AND original_mime_type IS NOT NULL
      AND original_mime_type IN ('image/jpeg','image/png')
    )
  );

CREATE OR REPLACE FUNCTION hbce_photo3_guard_completion()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  valid_count integer;
  distinct_digest_count integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'STAGING' THEN
      RAISE EXCEPTION 'PHOTO3_INITIAL_STATE_INVALID';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.acquisition_id IS DISTINCT FROM OLD.acquisition_id
    OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
    OR NEW.onboarding_id IS DISTINCT FROM OLD.onboarding_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.protocol_version IS DISTINCT FROM OLD.protocol_version
  THEN
    RAISE EXCEPTION 'PHOTO3_BINDING_IMMUTABLE';
  END IF;

  IF OLD.status <> 'STAGING' THEN
    RAISE EXCEPTION 'PHOTO3_TERMINAL_STATE_IMMUTABLE';
  END IF;

  IF NEW.status NOT IN (
    'COMPLETE',
    'FAILED',
    'RECONCILIATION_REQUIRED'
  ) THEN
    RAISE EXCEPTION 'PHOTO3_TRANSITION_INVALID';
  END IF;

  IF NEW.status = 'COMPLETE' THEN
    SELECT
      count(*),
      count(DISTINCT a.sha256)
    INTO
      valid_count,
      distinct_digest_count
    FROM hbce_photo3_acquisition_artifacts AS l
    JOIN hbce_private_artifacts AS a
      ON a.artifact_id = l.artifact_id
      AND a.subject_id = l.subject_id
      AND a.onboarding_id = l.onboarding_id
    WHERE l.acquisition_id = NEW.acquisition_id
      AND l.subject_id = NEW.subject_id
      AND l.onboarding_id = NEW.onboarding_id
      AND a.artifact_kind = 'PHOTO_EVIDENCE'
      AND a.sha256 ~ '^[0-9a-f]{64}$'
      AND (
        (NEW.protocol_version = 'HBCE-PHOTO3-v1.0'
          AND a.mime_type IN ('image/jpeg','image/png')
          AND a.size_bytes BETWEEN 1 AND 1048576)
        OR
        (NEW.protocol_version = 'HBCE-PHOTO3-v2.0'
          AND a.mime_type = 'application/octet-stream'
          AND a.size_bytes BETWEEN 39 AND 1048614)
      );

    IF valid_count <> 3
      OR distinct_digest_count <> 3
    THEN
      RAISE EXCEPTION 'PHOTO3_EVIDENCE_INCOMPLETE';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION hbce_photo3_guard_artifact_link()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_status text;
  batch_protocol text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'PHOTO3_ARTIFACT_LINK_IMMUTABLE';
  END IF;

  SELECT status, protocol_version
  INTO batch_status, batch_protocol
  FROM hbce_photo3_acquisitions
  WHERE acquisition_id = NEW.acquisition_id
    AND subject_id = NEW.subject_id
    AND onboarding_id = NEW.onboarding_id
  FOR UPDATE;

  IF batch_status IS DISTINCT FROM 'STAGING' THEN
    RAISE EXCEPTION 'PHOTO3_BATCH_NOT_STAGING';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_private_artifacts
    WHERE artifact_id = NEW.artifact_id
      AND subject_id = NEW.subject_id
      AND onboarding_id = NEW.onboarding_id
      AND artifact_kind = 'PHOTO_EVIDENCE'
      AND sha256 ~ '^[0-9a-f]{64}$'
      AND (
        (batch_protocol = 'HBCE-PHOTO3-v1.0'
          AND mime_type IN ('image/jpeg','image/png')
          AND size_bytes BETWEEN 1 AND 1048576)
        OR
        (batch_protocol = 'HBCE-PHOTO3-v2.0'
          AND mime_type = 'application/octet-stream'
          AND size_bytes BETWEEN 39 AND 1048614)
      )
  ) THEN
    RAISE EXCEPTION 'PHOTO3_ARTIFACT_INVALID';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION hbce_photo3_guard_upload_intent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_status text;
  batch_protocol text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'PHOTO3_UPLOAD_INTENT_IMMUTABLE';
  END IF;

  SELECT status, protocol_version
  INTO batch_status, batch_protocol
  FROM hbce_photo3_acquisitions
  WHERE acquisition_id = NEW.acquisition_id
    AND onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id
  FOR UPDATE;

  IF batch_status IS DISTINCT FROM 'STAGING' THEN
    RAISE EXCEPTION
      'PHOTO3_BATCH_NOT_STAGING';
  END IF;

  IF NOT (
    (batch_protocol = 'HBCE-PHOTO3-v1.0'
      AND NEW.mime_type IN ('image/jpeg','image/png'))
    OR
    (batch_protocol = 'HBCE-PHOTO3-v2.0'
      AND NEW.mime_type = 'application/octet-stream')
  ) THEN
    RAISE EXCEPTION 'PHOTO3_PROFILE_MISMATCH';
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
