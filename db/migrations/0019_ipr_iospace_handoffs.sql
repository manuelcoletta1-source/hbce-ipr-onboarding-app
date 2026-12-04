BEGIN;

CREATE TABLE hbce_ipr_v4_iospace_handoffs (
  handoff_id text PRIMARY KEY,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  human_ipr text NOT NULL
    CHECK (human_ipr ~ '^IPR-[A-Z0-9]{12,80}$'),

  certificate05_sha256 text NOT NULL
    CHECK (certificate05_sha256 ~ '^[a-f0-9]{64}$'),

  certificate06_sha256 text NOT NULL
    CHECK (certificate06_sha256 ~ '^[a-f0-9]{64}$'),

  issuer_key_id text NOT NULL,

  payload_sha256 text NOT NULL UNIQUE
    CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),

  issuer_signature text NOT NULL
    CHECK (issuer_signature ~ '^[A-Za-z0-9_-]{86}$'),

  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,

  created_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CHECK (expires_at > issued_at),

  CHECK (
    expires_at <= issued_at + interval '300 seconds'
  ),

  CHECK (created_at >= issued_at),

  CHECK (certificate05_sha256 <> certificate06_sha256),

  FOREIGN KEY (
    onboarding_id,
    subject_id,
    certificate05_sha256
  )
  REFERENCES hbce_ipr_v4_certificates (
    onboarding_id,
    subject_id,
    payload_sha256
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id,
    certificate06_sha256
  )
  REFERENCES hbce_ipr_v4_certificates (
    onboarding_id,
    subject_id,
    payload_sha256
  ),

  FOREIGN KEY (
    human_ipr,
    subject_id,
    onboarding_id
  )
  REFERENCES hbce_ipr_records (
    ipr_id,
    subject_id,
    onboarding_id
  )
);

CREATE TABLE hbce_ipr_v4_iospace_consumptions (
  handoff_id text PRIMARY KEY
    REFERENCES hbce_ipr_v4_iospace_handoffs(handoff_id),

  consumption_id text NOT NULL UNIQUE,

  runtime_ipr text NOT NULL
    CHECK (runtime_ipr = 'IPR-AI-0001'),

  audience text NOT NULL
    CHECK (audience = 'HBCE-JOKER-C2'),

  consumed_at timestamptz NOT NULL
    DEFAULT statement_timestamp()
);

CREATE FUNCTION hbce_validate_iospace_handoff()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN

  PERFORM 1
  FROM hbce_onboardings
  WHERE onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id
    AND revocation_state = 'clear'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IOSPACE_ONBOARDING_DENIED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_certificates c5
    JOIN hbce_ipr_v4_certificates c6
      ON c6.onboarding_id = c5.onboarding_id
      AND c6.subject_id = c5.subject_id
      AND c6.previous_payload_sha256 = c5.payload_sha256
    JOIN hbce_operational_certificates oc
      ON oc.certificate_id = c5.certificate_id
      AND oc.payload_sha256 = c5.payload_sha256
    JOIN hbce_ipr_records i
      ON i.ipr_id = oc.ipr_id
      AND i.subject_id = oc.subject_id
      AND i.onboarding_id = oc.onboarding_id
    JOIN hbce_ipr_cards card
      ON card.ipr_card_id = oc.ipr_card_id
      AND card.ipr_id = i.ipr_id
      AND card.subject_id = i.subject_id
      AND card.onboarding_id = i.onboarding_id
    WHERE c5.onboarding_id = NEW.onboarding_id
      AND c5.subject_id = NEW.subject_id
      AND c5.gate_number = 5
      AND c6.gate_number = 6
      AND c5.payload_sha256 = NEW.certificate05_sha256
      AND c6.payload_sha256 = NEW.certificate06_sha256
      AND c6.issuer_key_id = NEW.issuer_key_id
      AND c6.issued_at <= NEW.issued_at
      AND i.ipr_id = NEW.human_ipr
      AND i.status = 'verified'
      AND card.status = 'issued'
      AND oc.status = 'active'
      AND oc.scope = 'JOKER_C2_ACCESS'
  ) THEN
    RAISE EXCEPTION 'IOSPACE_CERTIFICATE_CHAIN_INVALID';
  END IF;

  IF EXISTS (
    SELECT 1 FROM hbce_revocations
    WHERE onboarding_id = NEW.onboarding_id
      AND subject_id = NEW.subject_id
      AND revocation_state <> 'clear'
  ) THEN
    RAISE EXCEPTION 'IOSPACE_AUTHORITY_REVOKED';
  END IF;

  IF NEW.expires_at <= statement_timestamp() THEN
    RAISE EXCEPTION 'IOSPACE_HANDOFF_EXPIRED';
  END IF;

  RETURN NEW;

END;
$$;

CREATE FUNCTION hbce_validate_iospace_consumption()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  h hbce_ipr_v4_iospace_handoffs%ROWTYPE;
BEGIN

  SELECT * INTO h
  FROM hbce_ipr_v4_iospace_handoffs
  WHERE handoff_id = NEW.handoff_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IOSPACE_HANDOFF_NOT_FOUND';
  END IF;

  PERFORM 1
  FROM hbce_onboardings
  WHERE onboarding_id = h.onboarding_id
    AND subject_id = h.subject_id
    AND revocation_state = 'clear'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IOSPACE_ONBOARDING_DENIED';
  END IF;

  IF h.issued_at > statement_timestamp()
     OR h.expires_at <= statement_timestamp()
  THEN
    RAISE EXCEPTION 'IOSPACE_HANDOFF_EXPIRED';
  END IF;

  IF NEW.consumed_at <> statement_timestamp() THEN
    RAISE EXCEPTION 'IOSPACE_CONSUMPTION_TIME_INVALID';
  END IF;

  IF EXISTS (
    SELECT 1 FROM hbce_revocations
    WHERE onboarding_id = h.onboarding_id
      AND subject_id = h.subject_id
      AND revocation_state <> 'clear'
  ) THEN
    RAISE EXCEPTION 'IOSPACE_AUTHORITY_REVOKED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_operational_certificates oc
    JOIN hbce_ipr_records i
      ON i.ipr_id = oc.ipr_id
      AND i.subject_id = oc.subject_id
      AND i.onboarding_id = oc.onboarding_id
    JOIN hbce_ipr_cards card
      ON card.ipr_card_id = oc.ipr_card_id
      AND card.ipr_id = i.ipr_id
      AND card.subject_id = i.subject_id
      AND card.onboarding_id = i.onboarding_id
    WHERE oc.onboarding_id = h.onboarding_id
      AND oc.subject_id = h.subject_id
      AND oc.payload_sha256 = h.certificate05_sha256
      AND oc.status = 'active'
      AND oc.scope = 'JOKER_C2_ACCESS'
      AND i.ipr_id = h.human_ipr
      AND i.status = 'verified'
      AND card.status = 'issued'
  ) THEN
    RAISE EXCEPTION 'IOSPACE_AUTHORITY_INVALID';
  END IF;

  RETURN NEW;

END;
$$;

CREATE TRIGGER hbce_iospace_handoff_validate
BEFORE INSERT
ON hbce_ipr_v4_iospace_handoffs
FOR EACH ROW
EXECUTE FUNCTION hbce_validate_iospace_handoff();

CREATE TRIGGER hbce_iospace_consumption_validate
BEFORE INSERT
ON hbce_ipr_v4_iospace_consumptions
FOR EACH ROW
EXECUTE FUNCTION hbce_validate_iospace_consumption();

CREATE TRIGGER hbce_iospace_handoff_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_v4_iospace_handoffs
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_append_only_mutation();

CREATE TRIGGER hbce_iospace_consumption_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_v4_iospace_consumptions
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_append_only_mutation();

REVOKE ALL ON hbce_ipr_v4_iospace_handoffs FROM PUBLIC;
REVOKE ALL ON hbce_ipr_v4_iospace_consumptions FROM PUBLIC;

COMMIT;
