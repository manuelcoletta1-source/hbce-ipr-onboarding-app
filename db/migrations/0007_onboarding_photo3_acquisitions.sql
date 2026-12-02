BEGIN;

CREATE TABLE hbce_photo3_acquisitions (
  acquisition_id text PRIMARY KEY,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,

  protocol_version text NOT NULL
    DEFAULT 'HBCE-PHOTO3-v1.0',

  status text NOT NULL
    DEFAULT 'STAGING',

  consent boolean NOT NULL,

  verification_status text NOT NULL
    DEFAULT 'MANUAL_REVIEW_REQUIRED',

  liveness_verified boolean NOT NULL
    DEFAULT false,

  created_at timestamptz NOT NULL
    DEFAULT now(),

  completed_at timestamptz,

  CONSTRAINT hbce_photo3_subject_fk
    FOREIGN KEY (onboarding_id, subject_id)
    REFERENCES hbce_onboardings(
      onboarding_id, subject_id
    ),

  CONSTRAINT hbce_photo3_binding_unique
    UNIQUE (
      acquisition_id,
      onboarding_id,
      subject_id
    ),

  CONSTRAINT hbce_photo3_protocol_valid
    CHECK (
      protocol_version = 'HBCE-PHOTO3-v1.0'
    ),

  CONSTRAINT hbce_photo3_status_valid
    CHECK (
      status IN (
        'STAGING',
        'COMPLETE',
        'FAILED',
        'RECONCILIATION_REQUIRED'
      )
    ),

  CONSTRAINT hbce_photo3_consent_required
    CHECK (consent = true),

  CONSTRAINT hbce_photo3_review_required
    CHECK (
      verification_status =
        'MANUAL_REVIEW_REQUIRED'
    ),

  CONSTRAINT hbce_photo3_no_liveness_claim
    CHECK (liveness_verified = false),

  CONSTRAINT hbce_photo3_completion_valid
    CHECK (
      (status = 'COMPLETE'
        AND completed_at IS NOT NULL)
      OR
      (status <> 'COMPLETE'
        AND completed_at IS NULL)
    )
);

ALTER TABLE hbce_private_artifacts
  ADD CONSTRAINT hbce_private_artifacts_binding_unique
  UNIQUE (
    artifact_id,
    onboarding_id,
    subject_id
  );

CREATE TABLE hbce_photo3_acquisition_artifacts (
  acquisition_id text NOT NULL,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  artifact_id text NOT NULL,

  pose text NOT NULL,

  created_at timestamptz NOT NULL
    DEFAULT now(),

  PRIMARY KEY (acquisition_id, pose),

  CONSTRAINT hbce_photo3_pose_valid
    CHECK (
      pose IN ('FRONT', 'LEFT', 'RIGHT')
    ),

  CONSTRAINT hbce_photo3_artifact_unique
    UNIQUE (artifact_id),

  CONSTRAINT hbce_photo3_acquisition_fk
    FOREIGN KEY (
      acquisition_id,
      onboarding_id,
      subject_id
    )
    REFERENCES hbce_photo3_acquisitions(
      acquisition_id,
      onboarding_id,
      subject_id
    ),

  CONSTRAINT hbce_photo3_artifact_fk
    FOREIGN KEY (
      artifact_id,
      onboarding_id,
      subject_id
    )
    REFERENCES hbce_private_artifacts(
      artifact_id,
      onboarding_id,
      subject_id
    )
);

CREATE INDEX hbce_photo3_subject_idx
  ON hbce_photo3_acquisitions(
    subject_id,
    onboarding_id,
    created_at
  );

CREATE UNIQUE INDEX hbce_photo3_active_batch_idx
  ON hbce_photo3_acquisitions(
    onboarding_id,
    subject_id
  )
  WHERE status IN (
    'STAGING',
    'COMPLETE',
    'RECONCILIATION_REQUIRED'
  );


CREATE FUNCTION hbce_photo3_guard_completion()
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
      AND a.mime_type IN ('image/jpeg', 'image/png')
      AND a.size_bytes BETWEEN 1 AND 1048576;

    IF valid_count <> 3
      OR distinct_digest_count <> 3
    THEN
      RAISE EXCEPTION 'PHOTO3_EVIDENCE_INCOMPLETE';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_completion_guard
BEFORE INSERT OR UPDATE
ON hbce_photo3_acquisitions
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_completion();

CREATE FUNCTION hbce_photo3_guard_artifact_link()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_status text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'PHOTO3_ARTIFACT_LINK_IMMUTABLE';
  END IF;

  SELECT status
  INTO batch_status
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
      AND mime_type IN ('image/jpeg', 'image/png')
      AND size_bytes BETWEEN 1 AND 1048576
  ) THEN
    RAISE EXCEPTION 'PHOTO3_ARTIFACT_INVALID';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_artifact_link_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_photo3_acquisition_artifacts
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_artifact_link();

CREATE FUNCTION hbce_photo3_guard_batch_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'PHOTO3_BATCH_DELETE_DENIED';
END;
$$;

CREATE TRIGGER hbce_photo3_batch_delete_guard
BEFORE DELETE
ON hbce_photo3_acquisitions
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_batch_delete();

COMMIT;
