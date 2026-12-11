BEGIN;

CREATE TABLE hbce_photo3_review_consumptions (
  mandate_id text PRIMARY KEY,
  request_id text NOT NULL
    REFERENCES hbce_ipr_v4_gate05_requests(request_id),
  reviewer_id text NOT NULL,
  operator_key_id text NOT NULL,
  subject_id text NOT NULL,
  onboarding_id text NOT NULL,
  acquisition_id text NOT NULL,

  certificate04_sha256 text NOT NULL
    CHECK (certificate04_sha256 ~ '^[0-9a-f]{64}$'),

  payload_sha256 text NOT NULL UNIQUE
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),

  signature text NOT NULL
    CHECK (signature ~ '^[A-Za-z0-9_-]{86}$'),

  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,

  consumed_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CHECK (expires_at > issued_at),
  CHECK (expires_at <= issued_at + interval '300 seconds'),
  CHECK (consumed_at >= issued_at),
  CHECK (consumed_at < expires_at),

  FOREIGN KEY (
    acquisition_id,
    onboarding_id,
    subject_id
  ) REFERENCES hbce_photo3_acquisitions (
    acquisition_id,
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id,
    certificate04_sha256
  ) REFERENCES hbce_ipr_v4_certificates (
    onboarding_id,
    subject_id,
    payload_sha256
  )
);

CREATE FUNCTION hbce_guard_photo3_review_consumption()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.consumed_at <> statement_timestamp()
    OR NEW.issued_at > statement_timestamp()
    OR NEW.expires_at <= statement_timestamp()
  THEN
    RAISE EXCEPTION 'PHOTO3_REVIEW_TIME_DENIED';
  END IF;

  PERFORM 1
  FROM hbce_onboardings
  WHERE onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id
    AND revocation_state = 'clear'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PHOTO3_REVIEW_AUTHORITY_DENIED';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM hbce_revocations
    WHERE onboarding_id = NEW.onboarding_id
      AND subject_id = NEW.subject_id
      AND revocation_state <> 'clear'
  ) THEN
    RAISE EXCEPTION 'PHOTO3_REVIEW_REVOKED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_gate05_requests r
    JOIN hbce_ipr_v4_certificates c
      ON c.onboarding_id = r.onboarding_id
      AND c.subject_id = r.subject_id
      AND c.payload_sha256 = r.previous_payload_sha256
    JOIN hbce_photo3_acquisitions a
      ON a.onboarding_id = r.onboarding_id
      AND a.subject_id = r.subject_id
    WHERE r.request_id = NEW.request_id
      AND r.onboarding_id = NEW.onboarding_id
      AND r.subject_id = NEW.subject_id
      AND r.policy_accepted = true
      AND r.requested_at <= NEW.issued_at
      AND c.gate_number = 4
      AND c.payload_sha256 = NEW.certificate04_sha256
      AND a.acquisition_id = NEW.acquisition_id
      AND a.protocol_version = 'HBCE-PHOTO3-v2.0'
      AND a.status = 'COMPLETE'
      AND a.consent = true
      AND NOT EXISTS (
        SELECT 1
        FROM hbce_ipr_v4_gate05_decisions d
        WHERE d.request_id = r.request_id
      )
  ) THEN
    RAISE EXCEPTION 'PHOTO3_REVIEW_BINDING_DENIED';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_photo3_review_consumption_guard
BEFORE INSERT
ON hbce_photo3_review_consumptions
FOR EACH ROW
EXECUTE FUNCTION hbce_guard_photo3_review_consumption();

CREATE TRIGGER hbce_photo3_review_consumption_immutable
BEFORE UPDATE OR DELETE
ON hbce_photo3_review_consumptions
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_append_only_mutation();

REVOKE ALL
ON hbce_photo3_review_consumptions
FROM PUBLIC;

COMMIT;
