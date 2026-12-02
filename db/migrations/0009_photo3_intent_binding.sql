BEGIN;

CREATE FUNCTION hbce_photo3_guard_intent_binding()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_photo3_upload_intents AS i
    JOIN hbce_private_artifacts AS a
      ON a.artifact_id = i.artifact_id
      AND a.onboarding_id = i.onboarding_id
      AND a.subject_id = i.subject_id
      AND a.blob_reference = i.blob_reference
      AND a.sha256 = i.sha256
      AND a.mime_type = i.mime_type
      AND a.size_bytes = i.size_bytes
      AND a.artifact_kind = 'PHOTO_EVIDENCE'
    WHERE i.acquisition_id = NEW.acquisition_id
      AND i.onboarding_id = NEW.onboarding_id
      AND i.subject_id = NEW.subject_id
      AND i.artifact_id = NEW.artifact_id
      AND i.pose = NEW.pose
  ) THEN
    RAISE EXCEPTION
      'PHOTO3_UPLOAD_INTENT_BINDING_MISMATCH';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_intent_binding_guard
BEFORE INSERT
ON hbce_photo3_acquisition_artifacts
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_intent_binding();

CREATE FUNCTION hbce_photo3_guard_intent_completion()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  matched_count integer;
BEGIN
  IF NEW.status <> 'COMPLETE' THEN
    RETURN NEW;
  END IF;

  SELECT count(*)
  INTO matched_count
  FROM hbce_photo3_upload_intents AS i
  JOIN hbce_photo3_acquisition_artifacts AS l
    ON l.acquisition_id = i.acquisition_id
    AND l.onboarding_id = i.onboarding_id
    AND l.subject_id = i.subject_id
    AND l.artifact_id = i.artifact_id
    AND l.pose = i.pose
  JOIN hbce_private_artifacts AS a
    ON a.artifact_id = i.artifact_id
    AND a.onboarding_id = i.onboarding_id
    AND a.subject_id = i.subject_id
    AND a.blob_reference = i.blob_reference
    AND a.sha256 = i.sha256
    AND a.mime_type = i.mime_type
    AND a.size_bytes = i.size_bytes
    AND a.artifact_kind = 'PHOTO_EVIDENCE'
  WHERE i.acquisition_id = NEW.acquisition_id
    AND i.onboarding_id = NEW.onboarding_id
    AND i.subject_id = NEW.subject_id;

  IF matched_count <> 3 THEN
    RAISE EXCEPTION
      'PHOTO3_UPLOAD_INTENTS_INCOMPLETE';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_intent_completion_guard
BEFORE UPDATE
ON hbce_photo3_acquisitions
FOR EACH ROW
EXECUTE FUNCTION hbce_photo3_guard_intent_completion();

COMMIT;
