-- HBCE IPR 6GATE
-- Candidate certificate continuity registry.
-- No automatic identity or runtime authority.

BEGIN;

CREATE TABLE hbce_ipr_v4_certificates (
  certificate_id text PRIMARY KEY,

  protocol_version text NOT NULL
    DEFAULT 'HBCE-IPR-RELEASE-v4'
    CHECK (
      protocol_version = 'HBCE-IPR-RELEASE-v4'
    ),

  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  session_id text NOT NULL,

  gate_number smallint NOT NULL
    CHECK (gate_number BETWEEN 1 AND 6),

  issuer_key_id text NOT NULL,

  evidence_sha256 text NOT NULL
    CHECK (
      evidence_sha256 ~ '^[0-9a-f]{64}$'
    ),

  payload_sha256 text NOT NULL UNIQUE
    CHECK (
      payload_sha256 ~ '^[0-9a-f]{64}$'
    ),

  previous_payload_sha256 text,

  issuer_signature text NOT NULL
    CHECK (
      issuer_signature ~ '^[A-Za-z0-9_-]{86}$'
    ),

  issued_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (
    onboarding_id,
    gate_number
  ),

  UNIQUE (
    onboarding_id,
    subject_id,
    payload_sha256
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id
  )
  REFERENCES hbce_onboardings(
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (
    session_id,
    onboarding_id,
    subject_id
  )
  REFERENCES hbce_onboarding_sessions(
    session_id,
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id,
    previous_payload_sha256
  )
  REFERENCES hbce_ipr_v4_certificates(
    onboarding_id,
    subject_id,
    payload_sha256
  ),

  CHECK (
    (
      gate_number = 1
      AND previous_payload_sha256 IS NULL
    )
    OR
    (
      gate_number > 1
      AND previous_payload_sha256 IS NOT NULL
      AND previous_payload_sha256 ~ '^[0-9a-f]{64}$'
    )
  ),

  CHECK (
    length(btrim(certificate_id)) > 0
    AND length(btrim(issuer_key_id)) > 0
  ),

  CHECK (created_at >= issued_at)
);

CREATE FUNCTION hbce_ipr_v4_certificate_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  prior_gate smallint;
  prior_time timestamptz;
  session_state text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'IPR_V4_CERTIFICATE_IMMUTABLE';
  END IF;

  SELECT issued_state
  INTO session_state
  FROM hbce_onboarding_sessions
  WHERE session_id = NEW.session_id
    AND subject_id = NEW.subject_id
    AND onboarding_id = NEW.onboarding_id;

  IF session_state IS DISTINCT FROM
    'CONTACT_VERIFIED'
  THEN
    RAISE EXCEPTION
      'IPR_V4_CONTACT_AUTHORITY_REQUIRED';
  END IF;

  IF NEW.gate_number > 1 THEN

    SELECT gate_number, issued_at
    INTO prior_gate, prior_time
    FROM hbce_ipr_v4_certificates
    WHERE onboarding_id = NEW.onboarding_id
      AND subject_id = NEW.subject_id
      AND payload_sha256 =
        NEW.previous_payload_sha256;

    IF prior_gate IS DISTINCT FROM
      (NEW.gate_number - 1)
    THEN
      RAISE EXCEPTION
        'IPR_V4_PREDECESSOR_REQUIRED';
    END IF;

    IF NEW.issued_at < prior_time THEN
      RAISE EXCEPTION
        'IPR_V4_TIMESTAMP_ORDER_INVALID';
    END IF;

  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_ipr_v4_certificate_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_ipr_v4_certificates
FOR EACH ROW
EXECUTE FUNCTION hbce_ipr_v4_certificate_guard();

REVOKE ALL
ON hbce_ipr_v4_certificates
FROM PUBLIC;

COMMIT;
