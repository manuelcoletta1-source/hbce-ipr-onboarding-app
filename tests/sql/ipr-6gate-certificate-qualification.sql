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
  ('CERT-S1',now(),now()),
  ('CERT-S2',now(),now());

INSERT INTO hbce_onboardings (
  onboarding_id,
  subject_id,
  state_version,
  created_at,
  updated_at
)
VALUES
(
  'CERT-O1',
  'CERT-S1',
  'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
  now(),now()
),
(
  'CERT-O2',
  'CERT-S2',
  'HBCE-IPR-ONBOARDING-CANONICAL-SUBJECT-STATE-v1.0',
  now(),now()
);

INSERT INTO hbce_onboarding_sessions (
  session_id,
  onboarding_id,
  subject_id,
  token_sha256,
  issued_state,
  issued_at,
  absolute_expires_at,
  created_at
)
VALUES
(
  'CERT-START-1',
  'CERT-O1',
  'CERT-S1',
  repeat('a',64),
  'STARTED',
  now(),
  now() + interval '1 hour',
  now()
),
(
  'CERT-START-2',
  'CERT-O2',
  'CERT-S2',
  repeat('b',64),
  'STARTED',
  now(),
  now() + interval '1 hour',
  now()
);

INSERT INTO hbce_onboarding_sessions (
  session_id,
  onboarding_id,
  subject_id,
  token_sha256,
  issued_state,
  issued_at,
  absolute_expires_at,
  rotated_from_session_id,
  created_at
)
VALUES
(
  'CERT-SESSION-1',
  'CERT-O1',
  'CERT-S1',
  repeat('c',64),
  'CONTACT_VERIFIED',
  now(),
  now() + interval '1 hour',
  'CERT-START-1',
  now()
),
(
  'CERT-SESSION-2',
  'CERT-O2',
  'CERT-S2',
  repeat('d',64),
  'CONTACT_VERIFIED',
  now(),
  now() + interval '1 hour',
  'CERT-START-2',
  now()
);

-- Structural fixtures only.
-- Synthetic hashes and signatures are not
-- evidence of real cryptographic issuance.

CREATE FUNCTION pg_temp.insert_cert(
  cert_id text,
  gate_id integer,
  digest text,
  predecessor text,
  sess text,
  onboarding text,
  subject text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO hbce_ipr_v4_certificates (
    certificate_id,
    onboarding_id,
    subject_id,
    session_id,
    gate_number,
    issuer_key_id,
    evidence_sha256,
    payload_sha256,
    previous_payload_sha256,
    issuer_signature,
    issued_at
  )
  VALUES (
    cert_id,
    onboarding,
    subject,
    sess,
    gate_id,
    'SYNTHETIC-TEST-KEY',
    repeat('e',64),
    digest,
    predecessor,
    repeat('A',86),
    now()
  );
END;
$$;

SELECT pg_temp.expect_rejection(
  $q$
    SELECT pg_temp.insert_cert(
      'DENIED-01',1,repeat('1',64),NULL,
      'CERT-START-1','CERT-O1','CERT-S1'
    )
  $q$,
  'IPR_V4_CONTACT_AUTHORITY_REQUIRED',
  'CERT-SQL-01 CONTACT REQUIRED'
);

SELECT pg_temp.expect_rejection(
  $q$
    SELECT pg_temp.insert_cert(
      'DENIED-02',2,repeat('2',64),
      repeat('1',64),
      'CERT-SESSION-1','CERT-O1','CERT-S1'
    )
  $q$,
  'IPR_V4_PREDECESSOR_REQUIRED',
  'CERT-SQL-02 PREDECESSOR REQUIRED'
);

SELECT pg_temp.insert_cert(
  'CERT-01',1,repeat('1',64),NULL,
  'CERT-SESSION-1','CERT-O1','CERT-S1'
);

\echo CERT-SQL-03 PASS: root registered

SELECT pg_temp.expect_rejection(
  $q$
    SELECT pg_temp.insert_cert(
      'DENIED-03',3,repeat('3',64),
      repeat('1',64),
      'CERT-SESSION-1','CERT-O1','CERT-S1'
    )
  $q$,
  'IPR_V4_PREDECESSOR_REQUIRED',
  'CERT-SQL-04 GATE SKIP DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    SELECT pg_temp.insert_cert(
      'DENIED-04',2,repeat('2',64),
      repeat('1',64),
      'CERT-SESSION-2','CERT-O2','CERT-S2'
    )
  $q$,
  'IPR_V4_PREDECESSOR_REQUIRED',
  'CERT-SQL-05 CROSS SUBJECT DENIED'
);

DO $$
DECLARE
  g integer;
BEGIN
  FOR g IN 2..6 LOOP
    PERFORM pg_temp.insert_cert(
      'CERT-0' || g,
      g,
      repeat(g::text,64),
      repeat((g-1)::text,64),
      'CERT-SESSION-1',
      'CERT-O1',
      'CERT-S1'
    );
  END LOOP;

  IF (
    SELECT count(*)
    FROM hbce_ipr_v4_certificates
    WHERE onboarding_id = 'CERT-O1'
  ) <> 6 THEN
    RAISE EXCEPTION 'CHAIN_INCOMPLETE';
  END IF;
END;
$$;

\echo CERT-SQL-06 PASS: six linked records

SELECT pg_temp.expect_rejection(
  $q$
    SELECT pg_temp.insert_cert(
      'DUPLICATE-01',1,repeat('f',64),NULL,
      'CERT-SESSION-1','CERT-O1','CERT-S1'
    )
  $q$,
  'duplicate key',
  'CERT-SQL-07 DUPLICATE DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    UPDATE hbce_ipr_v4_certificates
    SET evidence_sha256 = repeat('f',64)
    WHERE certificate_id = 'CERT-01'
  $q$,
  'IPR_V4_CERTIFICATE_IMMUTABLE',
  'CERT-SQL-08 UPDATE DENIED'
);

SELECT pg_temp.expect_rejection(
  $q$
    DELETE FROM hbce_ipr_v4_certificates
    WHERE certificate_id = 'CERT-01'
  $q$,
  'IPR_V4_CERTIFICATE_IMMUTABLE',
  'CERT-SQL-09 DELETE DENIED'
);

SELECT
  gate_number,
  certificate_id,
  left(payload_sha256,12) AS digest_prefix,
  left(previous_payload_sha256,12)
    AS predecessor_prefix
FROM hbce_ipr_v4_certificates
ORDER BY gate_number;

ROLLBACK;

\echo HBCE CERTIFICATE REGISTRY SQL 9/9 PASS
