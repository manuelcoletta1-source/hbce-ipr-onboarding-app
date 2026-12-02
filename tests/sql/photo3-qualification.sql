\set ON_ERROR_STOP on
\pset pager off

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'hbce_photo3_lab' THEN
    RAISE EXCEPTION 'LAB_DATABASE_REQUIRED';
  END IF;

  IF EXISTS (SELECT 1 FROM hbce_subjects)
    OR EXISTS (SELECT 1 FROM hbce_onboardings)
    OR EXISTS (SELECT 1 FROM hbce_private_artifacts)
    OR EXISTS (SELECT 1 FROM hbce_photo3_acquisitions)
  THEN
    RAISE EXCEPTION 'EMPTY_LAB_REQUIRED';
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
    '% FAIL: operation accepted',
    test_id;
END;
$$;

INSERT INTO hbce_subjects (
  subject_id,
  created_at,
  updated_at
)
VALUES
  ('LAB-S1', now(), now()),
  ('LAB-S2', now(), now()),
  ('LAB-S3', now(), now());

INSERT INTO hbce_onboardings (
  onboarding_id,
  subject_id,
  state_version,
  created_at,
  updated_at
)
VALUES
  (
    'LAB-O1', 'LAB-S1',
    'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
    now(), now()
  ),
  (
    'LAB-O2', 'LAB-S2',
    'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
    now(), now()
  ),
  (
    'LAB-O3', 'LAB-S3',
    'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
    now(), now()
  );

INSERT INTO hbce_photo3_acquisitions (
  acquisition_id,
  onboarding_id,
  subject_id,
  consent
)
VALUES
  ('LAB-B1', 'LAB-O1', 'LAB-S1', true),
  ('LAB-B2', 'LAB-O2', 'LAB-S2', true),
  ('LAB-B3', 'LAB-O3', 'LAB-S3', true);

\echo SQL-02 PASS: staging acquisitions created

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'LAB-B1'
  $q$,
  'PHOTO3_EVIDENCE_INCOMPLETE',
  'SQL-03 EMPTY COMPLETION'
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
VALUES
  (
    'LAB-A1', 'LAB-O1', 'LAB-S1',
    'PHOTO_EVIDENCE', 'lab/front-1',
    repeat('a',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A2', 'LAB-O1', 'LAB-S1',
    'PHOTO_EVIDENCE', 'lab/left-1',
    repeat('b',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A3', 'LAB-O1', 'LAB-S1',
    'PHOTO_EVIDENCE', 'lab/right-1',
    repeat('c',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A4', 'LAB-O2', 'LAB-S2',
    'PHOTO_EVIDENCE', 'lab/front-2',
    repeat('d',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A5', 'LAB-O2', 'LAB-S2',
    'PHOTO_EVIDENCE', 'lab/left-2',
    repeat('d',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A6', 'LAB-O2', 'LAB-S2',
    'PHOTO_EVIDENCE', 'lab/right-2',
    repeat('e',64), 'image/jpeg', 2048, now()
  ),
  (
    'LAB-A7', 'LAB-O1', 'LAB-S1',
    'IDENTITY_DOCUMENT', 'lab/document-1',
    repeat('f',64), 'image/jpeg', 2048, now()
  );

INSERT INTO hbce_photo3_acquisition_artifacts (
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
)
VALUES
  ('LAB-B1','LAB-O1','LAB-S1','LAB-A1','FRONT'),
  ('LAB-B1','LAB-O1','LAB-S1','LAB-A2','LEFT');

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'LAB-B1'
  $q$,
  'PHOTO3_EVIDENCE_INCOMPLETE',
  'SQL-04 TWO PHOTO COMPLETION'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_photo3_acquisition_artifacts (
      acquisition_id, onboarding_id,
      subject_id, artifact_id, pose
    )
    VALUES (
      'LAB-B1','LAB-O1','LAB-S1',
      'LAB-A4','RIGHT'
    )
  $q$,
  'PHOTO3_ARTIFACT_INVALID',
  'SQL-07 CROSS SUBJECT ARTIFACT'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_photo3_acquisition_artifacts (
      acquisition_id, onboarding_id,
      subject_id, artifact_id, pose
    )
    VALUES (
      'LAB-B1','LAB-O1','LAB-S1',
      'LAB-A7','RIGHT'
    )
  $q$,
  'PHOTO3_ARTIFACT_INVALID',
  'SQL-08 WRONG ARTIFACT KIND'
);

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET subject_id = 'LAB-S2',
        status = 'FAILED'
    WHERE acquisition_id = 'LAB-B1'
  $q$,
  'PHOTO3_BINDING_IMMUTABLE',
  'SQL-09 BINDING MUTATION'
);

INSERT INTO hbce_photo3_acquisition_artifacts (
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
)
VALUES
  ('LAB-B1','LAB-O1','LAB-S1','LAB-A3','RIGHT');

UPDATE hbce_photo3_acquisitions
SET status = 'COMPLETE',
    completed_at = now()
WHERE acquisition_id = 'LAB-B1';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_photo3_acquisitions
    WHERE acquisition_id = 'LAB-B1'
      AND status = 'COMPLETE'
      AND completed_at IS NOT NULL
      AND liveness_verified = false
      AND verification_status =
        'MANUAL_REVIEW_REQUIRED'
  ) THEN
    RAISE EXCEPTION 'SQL-05 FAIL';
  END IF;

  RAISE NOTICE 'SQL-05 PASS: complete custody';
END;
$$;

INSERT INTO hbce_photo3_acquisition_artifacts (
  acquisition_id,
  onboarding_id,
  subject_id,
  artifact_id,
  pose
)
VALUES
  ('LAB-B2','LAB-O2','LAB-S2','LAB-A4','FRONT'),
  ('LAB-B2','LAB-O2','LAB-S2','LAB-A5','LEFT'),
  ('LAB-B2','LAB-O2','LAB-S2','LAB-A6','RIGHT');

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'LAB-B2'
  $q$,
  'PHOTO3_EVIDENCE_INCOMPLETE',
  'SQL-06 DUPLICATE DIGEST'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_photo3_acquisition_artifacts
    WHERE acquisition_id = 'LAB-B1'
      AND pose = 'FRONT'
  $q$,
  'PHOTO3_ARTIFACT_LINK_IMMUTABLE',
  'SQL-10 IMMUTABLE LINK'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_photo3_acquisitions (
      acquisition_id, onboarding_id,
      subject_id, consent
    )
    VALUES (
      'LAB-B4','LAB-O1','LAB-S1',true
    )
  $q$,
  'hbce_photo3_active_batch_idx',
  'SQL-11A SINGLE ACTIVE BATCH'
);

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'FAILED',
        completed_at = NULL
    WHERE acquisition_id = 'LAB-B1'
  $q$,
  'PHOTO3_TERMINAL_STATE_IMMUTABLE',
  'SQL-12 TERMINAL STATE MUTATION'
);

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_photo3_acquisitions
    SET status = 'FAILED',
        liveness_verified = true
    WHERE acquisition_id = 'LAB-B3'
  $q$,
  'hbce_photo3_no_liveness_claim',
  'SQL-13 FALSE LIVENESS CLAIM'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_photo3_acquisitions
    WHERE acquisition_id = 'LAB-B3'
  $q$,
  'PHOTO3_BATCH_DELETE_DENIED',
  'SQL-15 BATCH DELETE'
);

UPDATE hbce_photo3_acquisitions
SET status = 'RECONCILIATION_REQUIRED'
WHERE acquisition_id = 'LAB-B2';

UPDATE hbce_photo3_acquisitions
SET status = 'FAILED'
WHERE acquisition_id = 'LAB-B3';

SELECT
  acquisition_id,
  status,
  verification_status,
  liveness_verified
FROM hbce_photo3_acquisitions
ORDER BY acquisition_id;

ROLLBACK;

SELECT
  count(*) AS remaining_test_subjects
FROM hbce_subjects;

\echo PHOTO3_SQL_SEQUENTIAL_QUALIFICATION_PASS
