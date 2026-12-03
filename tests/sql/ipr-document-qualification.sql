\set ON_ERROR_STOP on
\pset pager off

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'hbce_document_lab'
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
VALUES
  ('DOC-S1', now(), now()),
  ('DOC-S2', now(), now());

INSERT INTO hbce_onboardings (
  onboarding_id,
  subject_id,
  state_version,
  created_at,
  updated_at
)
VALUES
(
  'DOC-O1',
  'DOC-S1',
  'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
  now(), now()
),
(
  'DOC-O2',
  'DOC-S2',
  'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
  now(), now()
);

INSERT INTO hbce_document_acquisitions (
  acquisition_id,
  onboarding_id,
  subject_id,
  gate_number
)
VALUES ('DOC-B1','DOC-O1','DOC-S1',2);

\echo DOC-01 PASS: fiscal staging created

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_document_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_EVIDENCE_INCOMPLETE',
  'DOC-02 EMPTY COMPLETION DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_document_acquisitions (
      acquisition_id, onboarding_id,
      subject_id, gate_number
    )
    VALUES ('DOC-DUP','DOC-O1','DOC-S1',2)
  $q$,
  'duplicate key',
  'DOC-03 DUPLICATE ACQUISITION DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_document_acquisitions (
      acquisition_id, onboarding_id,
      subject_id, gate_number
    )
    VALUES ('DOC-WRONG','DOC-O1','DOC-S2',2)
  $q$,
  'foreign key constraint',
  'DOC-04 SUBJECT MISMATCH DENIED'
);

INSERT INTO hbce_document_upload_intents (
  acquisition_id,
  onboarding_id,
  subject_id,
  side,
  artifact_id,
  blob_reference,
  sha256,
  mime_type,
  size_bytes
)
SELECT
  'DOC-B1',
  'DOC-O1',
  'DOC-S1',
  side,
  'artifact_00000000-0000-4000-8000-00000000000' || n,
  'hbce-private/fiscal-document/00000000-0000-4000-8000-00000000000' || n,
  repeat(digest_char,64),
  'application/octet-stream',
  2048
FROM (
  VALUES
    ('FRONT','1','a'),
    ('BACK','2','b')
) AS fixture(side,n,digest_char);

\echo DOC-05 PASS: front and back registered

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_document_upload_intents
    SET size_bytes = 4096
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_INTENT_IMMUTABLE',
  'DOC-06 INTENT UPDATE DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_document_upload_intents
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_INTENT_IMMUTABLE',
  'DOC-07 INTENT DELETE DENIED'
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
  'FISCAL_DOCUMENT',
  blob_reference,
  sha256,
  mime_type,
  size_bytes,
  now()
FROM hbce_document_upload_intents
WHERE acquisition_id = 'DOC-B1'
  AND side = 'FRONT';

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_document_acquisitions
    SET status = 'COMPLETE',
        completed_at = now()
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_EVIDENCE_INCOMPLETE',
  'DOC-08 SINGLE ARTIFACT DENIED'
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
  'FISCAL_DOCUMENT',
  blob_reference,
  sha256,
  mime_type,
  size_bytes,
  now()
FROM hbce_document_upload_intents
WHERE acquisition_id = 'DOC-B1'
  AND side = 'BACK';

UPDATE hbce_document_acquisitions
SET status = 'COMPLETE',
    completed_at = now()
WHERE acquisition_id = 'DOC-B1';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_document_acquisitions
    WHERE acquisition_id = 'DOC-B1'
      AND status = 'COMPLETE'
      AND completed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'DOC-09 FAIL';
  END IF;
END;
$$;

\echo DOC-09 PASS: fiscal custody complete

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_document_acquisitions
    SET status = 'RECONCILIATION_REQUIRED',
        completed_at = NULL
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_TERMINAL_STATE_IMMUTABLE',
  'DOC-10 TERMINAL UPDATE DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_document_acquisitions
    WHERE acquisition_id = 'DOC-B1'
  $q$,
  'DOCUMENT_BATCH_DELETE_DENIED',
  'DOC-11 BATCH DELETE DENIED'
);

INSERT INTO hbce_document_acquisitions (
  acquisition_id,
  onboarding_id,
  subject_id,
  gate_number
)
VALUES ('DOC-B2','DOC-O1','DOC-S1',3);

SELECT pg_temp.expect_rejection(
  $q$
    INSERT INTO hbce_document_upload_intents (
      acquisition_id,
      onboarding_id,
      subject_id,
      side,
      artifact_id,
      blob_reference,
      sha256,
      mime_type,
      size_bytes
    )
    VALUES (
      'DOC-B2','DOC-O1','DOC-S1','FRONT',
      'artifact_00000000-0000-4000-8000-000000000003',
      'hbce-private/fiscal-document/00000000-0000-4000-8000-000000000003',
      repeat('c',64),
      'application/octet-stream',
      2048
    )
  $q$,
  'DOCUMENT_BLOB_PATH_INVALID',
  'DOC-12 WRONG DOCUMENT PATH DENIED'
);

UPDATE hbce_document_acquisitions
SET status = 'RECONCILIATION_REQUIRED'
WHERE acquisition_id = 'DOC-B2';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_document_acquisitions
    WHERE acquisition_id = 'DOC-B2'
      AND status = 'RECONCILIATION_REQUIRED'
      AND completed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'DOC-13 FAIL';
  END IF;
END;
$$;

\echo DOC-13 PASS: reconciliation recorded

ROLLBACK;

\echo HBCE DOCUMENT SQL 13/13 PASS
