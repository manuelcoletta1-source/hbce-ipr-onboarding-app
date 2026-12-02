\set ON_ERROR_STOP on
\pset pager off

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'hbce_photo3_lab'
    OR inet_server_addr() IS NOT NULL
  THEN
    RAISE EXCEPTION 'LOCAL_LAB_REQUIRED';
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.expect_rejection(
  statement text,
  expected_message text,
  test_id text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    IF position(expected_message IN SQLERRM) = 0 THEN
      RAISE EXCEPTION
        '% unexpected error: %',
        test_id, SQLERRM;
    END IF;

    RAISE NOTICE '% PASS', test_id;
    RETURN;
  END;

  RAISE EXCEPTION
    '% FAIL: operation accepted', test_id;
END;
$$;

INSERT INTO hbce_subjects (
  subject_id, created_at, updated_at
)
VALUES ('INT-S1', now(), now());

INSERT INTO hbce_onboardings (
  onboarding_id,
  subject_id,
  state_version,
  created_at,
  updated_at
)
VALUES (
  'INT-O1',
  'INT-S1',
  'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
  now(), now()
);

INSERT INTO hbce_photo3_acquisitions (
  acquisition_id,
  onboarding_id,
  subject_id,
  consent
)
VALUES ('INT-B1','INT-O1','INT-S1',true);

INSERT INTO hbce_photo3_upload_intents (
  acquisition_id,
  onboarding_id,
  subject_id,
  pose,
  artifact_id,
  blob_reference,
  sha256,
  mime_type,
  size_bytes
)
SELECT
  'INT-B1',
  'INT-O1',
  'INT-S1',
  pose,
  'artifact_00000000-0000-4000-8000-00000000000' || n,
  'hbce-private/photo-evidence/00000000-0000-4000-8000-00000000000' || n,
  repeat(digest_char,64),
  'image/jpeg',
  2048
FROM (
  VALUES
    ('FRONT','1','a'),
    ('LEFT','2','b'),
    ('RIGHT','3','c')
) AS fixture(pose,n,digest_char);

\echo INT-01 PASS: three upload intents registered

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_upload_intents
    SET size_bytes = 4096
    WHERE acquisition_id = 'INT-B1'
      AND pose = 'FRONT'
  $q$,
  'PHOTO3_UPLOAD_INTENT_IMMUTABLE',
  'INT-02 IMMUTABILITY'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_photo3_upload_intents
    WHERE acquisition_id = 'INT-B1'
      AND pose = 'FRONT'
  $q$,
  'PHOTO3_UPLOAD_INTENT_IMMUTABLE',
  'INT-03 DELETE DENIED'
);

INSERT INTO hbce_private_artifacts (
  artifact_id,
  onboarding_id,
  subject_id,
  artifact_kind,
  blob_reference,
  sha256,
  mime_type,
  size_bytes,
  created_at
)
SELECT
  artifact_id,
  onboarding_id,
  subject_id,
  'PHOTO_EVIDENCE',
  blob_reference,
  sha256,
  mime_type,
  size_bytes,
  now()
FROM hbce_photo3_upload_intents
WHERE acquisition_id = 'INT-B1';

INSERT INTO hbce_private_artifacts (
  artifact_id,
  onboarding_id,
  subject_id,
  artifact_kind,
  blob_reference,
  sha256,
  mime_type,
  size_bytes,
  created_at
)
VALUES (
  'INT-UNPLANNED',
  'INT-O1',
  'INT-S1',
  'PHOTO_EVIDENCE',
  'lab/unplanned',
  repeat('d',64),
  'image/jpeg',
  2048,
  now()
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_photo3_acquisition_artifacts (
      acquisition_id,onboarding_id,
      subject_id,artifact_id,pose
    )
    VALUES (
      'INT-B1','INT-O1','INT-S1',
      'INT-UNPLANNED','FRONT'
    )
  $q$,
  'PHOTO3_UPLOAD_INTENT_BINDING_MISMATCH',
  'INT-04 UNPLANNED ARTIFACT'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_photo3_acquisition_artifacts (
      acquisition_id,onboarding_id,
      subject_id,artifact_id,pose
    )
    VALUES (
      'INT-B1','INT-O1','INT-S1',
      'artifact_00000000-0000-4000-8000-000000000001',
      'LEFT'
    )
  $q$,
  'PHOTO3_UPLOAD_INTENT_BINDING_MISMATCH',
  'INT-05 WRONG POSE'
);

INSERT INTO hbce_photo3_acquisition_artifacts (
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
)
SELECT
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
FROM hbce_photo3_upload_intents
WHERE acquisition_id = 'INT-B1'
  AND pose IN ('FRONT','LEFT');

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'INT-B1'
  $q$,
  'PHOTO3_EVIDENCE_INCOMPLETE',
  'INT-06 INCOMPLETE CUSTODY'
);

INSERT INTO hbce_photo3_acquisition_artifacts (
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
)
SELECT
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
FROM hbce_photo3_upload_intents
WHERE acquisition_id = 'INT-B1'
  AND pose = 'RIGHT';

UPDATE hbce_photo3_acquisitions
SET status = 'COMPLETE',
    completed_at = now()
WHERE acquisition_id = 'INT-B1';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_photo3_acquisitions
    WHERE acquisition_id = 'INT-B1'
      AND status = 'COMPLETE'
      AND completed_at IS NOT NULL
      AND liveness_verified = false
      AND verification_status =
        'MANUAL_REVIEW_REQUIRED'
  ) THEN
    RAISE EXCEPTION 'INT-07 FAIL';
  END IF;

  RAISE NOTICE 'INT-07 COMPLETE CUSTODY PASS';
END;
$$;

SELECT
  acquisition_id,
  status,
  verification_status,
  liveness_verified
FROM hbce_photo3_acquisitions
WHERE acquisition_id = 'INT-B1';

ROLLBACK;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM hbce_subjects
    WHERE subject_id = 'INT-S1'
  ) THEN
    RAISE EXCEPTION 'INT-08 ROLLBACK FAIL';
  END IF;

  RAISE NOTICE 'INT-08 ROLLBACK PASS';
END;
$$;

\echo PHOTO3_INTENT_QUALIFICATION_PASS
