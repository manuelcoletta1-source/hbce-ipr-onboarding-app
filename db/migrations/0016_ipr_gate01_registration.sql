-- HBCE IPR 6GATE
-- Gate 01 encrypted registration custody.
-- No identity verification or runtime authority.

BEGIN;

CREATE TABLE hbce_ipr_v4_registrations (
  registration_id text PRIMARY KEY,

  onboarding_id text NOT NULL UNIQUE,
  subject_id text NOT NULL,
  session_id text NOT NULL,

  certificate_id text NOT NULL UNIQUE,

  envelope_version text NOT NULL
    DEFAULT 'HBCE-GATE01-ENVELOPE-v1'
    CHECK (
      envelope_version =
        'HBCE-GATE01-ENVELOPE-v1'
    ),

  algorithm text NOT NULL
    DEFAULT 'AES-256-GCM'
    CHECK (algorithm = 'AES-256-GCM'),

  key_id text NOT NULL,

  nonce text NOT NULL
    CHECK (
      nonce ~ '^[A-Za-z0-9_-]{16}$'
    ),

  ciphertext text NOT NULL
    CHECK (
      length(ciphertext) BETWEEN 1 AND 8192
      AND ciphertext ~ '^[A-Za-z0-9_-]+$'
    ),

  auth_tag text NOT NULL
    CHECK (
      auth_tag ~ '^[A-Za-z0-9_-]{22}$'
    ),

  evidence_sha256 text NOT NULL
    CHECK (
      evidence_sha256 ~ '^[0-9a-f]{64}$'
    ),

  identity_verified boolean NOT NULL
    DEFAULT false
    CHECK (identity_verified = false),

  ipr_issuance_authorized boolean NOT NULL
    DEFAULT false
    CHECK (ipr_issuance_authorized = false),

  runtime_authorized boolean NOT NULL
    DEFAULT false
    CHECK (runtime_authorized = false),

  created_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (key_id, nonce),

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

  FOREIGN KEY (certificate_id)
  REFERENCES hbce_ipr_v4_certificates(
    certificate_id
  )
  DEFERRABLE INITIALLY DEFERRED
);

CREATE FUNCTION hbce_gate01_registration_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'GATE01_REGISTRATION_IMMUTABLE';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_gate01_registration_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_ipr_v4_registrations
FOR EACH ROW
EXECUTE FUNCTION hbce_gate01_registration_guard();

CREATE FUNCTION hbce_gate01_certificate_binding()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_certificates c
    WHERE c.certificate_id = NEW.certificate_id
      AND c.onboarding_id = NEW.onboarding_id
      AND c.subject_id = NEW.subject_id
      AND c.session_id = NEW.session_id
      AND c.gate_number = 1
      AND c.evidence_sha256 = NEW.evidence_sha256
  ) THEN
    RAISE EXCEPTION
      'GATE01_CERTIFICATE_BINDING_INVALID';
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER hbce_gate01_binding_guard
AFTER INSERT
ON hbce_ipr_v4_registrations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION hbce_gate01_certificate_binding();

CREATE FUNCTION hbce_gate01_require_registration()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.gate_number = 1
    AND NOT EXISTS (
      SELECT 1
      FROM hbce_ipr_v4_registrations r
      WHERE r.certificate_id = NEW.certificate_id
        AND r.onboarding_id = NEW.onboarding_id
        AND r.subject_id = NEW.subject_id
        AND r.session_id = NEW.session_id
        AND r.evidence_sha256 = NEW.evidence_sha256
    )
  THEN
    RAISE EXCEPTION
      'GATE01_REGISTRATION_REQUIRED';
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER hbce_gate01_required_guard
AFTER INSERT
ON hbce_ipr_v4_certificates
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION hbce_gate01_require_registration();

REVOKE ALL
ON hbce_ipr_v4_registrations
FROM PUBLIC;

COMMIT;
