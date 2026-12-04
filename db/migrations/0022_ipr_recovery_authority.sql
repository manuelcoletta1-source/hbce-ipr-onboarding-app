BEGIN;

CREATE TABLE hbce_ipr_recovery_authorizations (
  authorization_id text PRIMARY KEY,

  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  source_session_id text NOT NULL,

  certificate01_id text NOT NULL,
  certificate01_sha256 text NOT NULL
    CHECK (
      certificate01_sha256 ~ '^[0-9a-f]{64}$'
    ),

  operator_key_id text NOT NULL,

  authorization_scope text NOT NULL
    CHECK (
      authorization_scope =
      'CONTACT_RECONCILIATION'
    ),

  identity_evidence_sha256 text NOT NULL
    CHECK (
      identity_evidence_sha256 ~ '^[0-9a-f]{64}$'
    ),

  expected_email_digest text NOT NULL
    CHECK (
      expected_email_digest ~ '^[0-9a-f]{64}$'
    ),

  expected_phone_digest text NOT NULL
    CHECK (
      expected_phone_digest ~ '^[0-9a-f]{64}$'
    ),

  lookup_key_id text NOT NULL,

  challenge_sha256 text NOT NULL UNIQUE
    CHECK (
      challenge_sha256 ~ '^[0-9a-f]{64}$'
    ),

  payload_sha256 text NOT NULL UNIQUE
    CHECK (
      payload_sha256 ~ '^[0-9a-f]{64}$'
    ),

  signature text NOT NULL
    CHECK (
      signature ~ '^[A-Za-z0-9_-]{86}$'
    ),

  authorized_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,

  recorded_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CHECK (recorded_at >= authorized_at),

  CHECK (
    expires_at > authorized_at
    AND expires_at <=
      authorized_at + interval '15 minutes'
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id
  ) REFERENCES hbce_onboardings (
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (
    source_session_id,
    onboarding_id,
    subject_id
  ) REFERENCES hbce_onboarding_sessions (
    session_id,
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (certificate01_id)
    REFERENCES hbce_ipr_v4_certificates (
      certificate_id
    )
);

CREATE TABLE hbce_ipr_recovery_consumptions (
  consumption_id text PRIMARY KEY,

  authorization_id text NOT NULL UNIQUE
    REFERENCES hbce_ipr_recovery_authorizations (
      authorization_id
    ),

  recovery_session_id text NOT NULL UNIQUE
    REFERENCES hbce_onboarding_sessions (
      session_id
    ),

  consumed_at timestamptz NOT NULL
    DEFAULT statement_timestamp()
);

CREATE FUNCTION hbce_recovery_authority_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN

  IF NEW.expires_at <= statement_timestamp()
     OR NEW.authorized_at > statement_timestamp()
  THEN
    RAISE EXCEPTION
      'RECOVERY_TIME_INVALID';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_certificates c
    JOIN hbce_onboardings o
      ON o.onboarding_id = c.onboarding_id
      AND o.subject_id = c.subject_id
    WHERE c.certificate_id =
            NEW.certificate01_id
      AND c.payload_sha256 =
            NEW.certificate01_sha256
      AND c.gate_number = 1
      AND c.onboarding_id =
            NEW.onboarding_id
      AND c.subject_id =
            NEW.subject_id
      AND c.session_id =
            NEW.source_session_id
      AND o.revocation_state = 'clear'
  ) THEN
    RAISE EXCEPTION
      'RECOVERY_CERTIFICATE_BINDING_INVALID';
  END IF;

  RETURN NEW;

END;
$$;

CREATE TRIGGER hbce_recovery_authority_guard
BEFORE INSERT
ON hbce_ipr_recovery_authorizations
FOR EACH ROW
EXECUTE FUNCTION hbce_recovery_authority_guard();

CREATE TRIGGER hbce_recovery_authority_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_recovery_authorizations
FOR EACH ROW
EXECUTE FUNCTION
  hbce_reject_append_only_mutation();

CREATE TRIGGER hbce_recovery_consumption_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_recovery_consumptions
FOR EACH ROW
EXECUTE FUNCTION
  hbce_reject_append_only_mutation();

REVOKE ALL ON
  hbce_ipr_recovery_authorizations,
  hbce_ipr_recovery_consumptions
FROM PUBLIC;

COMMIT;
