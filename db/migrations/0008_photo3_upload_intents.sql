BEGIN;

CREATE TABLE hbce_photo3_upload_intents (
  acquisition_id text NOT NULL,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  pose text NOT NULL,
  artifact_id text NOT NULL UNIQUE,
  blob_reference text NOT NULL UNIQUE,
  sha256 text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (acquisition_id, pose),

  CONSTRAINT hbce_photo3_intent_binding_fk
    FOREIGN KEY (
      acquisition_id,
      onboarding_id,
      subject_id
    )
    REFERENCES hbce_photo3_acquisitions (
      acquisition_id,
      onboarding_id,
      subject_id
    ),

  CONSTRAINT hbce_photo3_intent_pose_valid
    CHECK (pose IN ('FRONT','LEFT','RIGHT')),

  CONSTRAINT hbce_photo3_intent_digest_valid
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),

  CONSTRAINT hbce_photo3_intent_mime_valid
    CHECK (mime_type IN ('image/jpeg','image/png')),

  CONSTRAINT hbce_photo3_intent_size_valid
    CHECK (size_bytes BETWEEN 1 AND 1048576),

  CONSTRAINT hbce_photo3_intent_artifact_valid
    CHECK (
      artifact_id ~
      '^artifact_[0-9a-f-]{36}$'
    ),

  CONSTRAINT hbce_photo3_intent_path_valid
    CHECK (
      blob_reference ~
      '^hbce-private/photo-evidence/[0-9a-f-]{36}$'
    ),

  CONSTRAINT hbce_photo3_intent_digest_unique
    UNIQUE (acquisition_id, sha256)
);

CREATE FUNCTION hbce_photo3_guard_upload_intent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_status text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'PHOTO3_UPLOAD_INTENT_IMMUTABLE';
  END IF;

  SELECT status
  INTO batch_status
  FROM hbce_photo3_acquisitions
  WHERE acquisition_id = NEW.acquisition_id
    AND onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id
  FOR UPDATE;

  IF batch_status IS DISTINCT FROM 'STAGING' THEN
    RAISE EXCEPTION
      'PHOTO3_BATCH_NOT_STAGING';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_upload_intent_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_photo3_upload_intents
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_upload_intent();

CREATE INDEX hbce_photo3_upload_intent_subject_idx
ON hbce_photo3_upload_intents (
  subject_id,
  onboarding_id
);

COMMIT;
