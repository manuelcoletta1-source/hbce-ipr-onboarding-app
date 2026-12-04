BEGIN;

CREATE TABLE hbce_ipr_v4_gate05_requests (
  request_id text PRIMARY KEY,

  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  session_id text NOT NULL,

  previous_payload_sha256 text NOT NULL
    CHECK (
      previous_payload_sha256 ~ '^[0-9a-f]{64}$'
    ),

  policy_version text NOT NULL,

  policy_sha256 text NOT NULL
    CHECK (
      policy_sha256 ~ '^[0-9a-f]{64}$'
    ),

  policy_accepted boolean NOT NULL
    CHECK (policy_accepted = true),

  requested_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  UNIQUE (
    onboarding_id,
    subject_id,
    previous_payload_sha256,
    policy_sha256
  ),

  FOREIGN KEY (
    onboarding_id,
    subject_id
  )
  REFERENCES hbce_onboardings(
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (session_id)
  REFERENCES hbce_onboarding_sessions(session_id),

  FOREIGN KEY (
    onboarding_id,
    subject_id,
    previous_payload_sha256
  )
  REFERENCES hbce_ipr_v4_certificates(
    onboarding_id,
    subject_id,
    payload_sha256
  )
);

CREATE FUNCTION hbce_gate05_guard_request()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_certificates c
    WHERE c.onboarding_id = NEW.onboarding_id
      AND c.subject_id = NEW.subject_id
      AND c.payload_sha256 =
          NEW.previous_payload_sha256
      AND c.gate_number = 4
  ) THEN
    RAISE EXCEPTION 'CERT04_REQUIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_onboarding_sessions s
    JOIN hbce_onboardings o
      ON o.onboarding_id = s.onboarding_id
      AND o.subject_id = s.subject_id
    WHERE s.session_id = NEW.session_id
      AND s.onboarding_id = NEW.onboarding_id
      AND s.subject_id = NEW.subject_id
      AND s.issued_state = 'CONTACT_VERIFIED'
      AND o.revocation_state = 'clear'
      AND s.issued_at <= statement_timestamp()
      AND s.absolute_expires_at >
          statement_timestamp()
      AND NOT EXISTS (
        SELECT 1
        FROM hbce_onboarding_session_events e
        WHERE e.session_id = s.session_id
          AND (
            e.event_type IN (
              'SESSION_ROTATED',
              'SESSION_REVOKED',
              'SESSION_EXPIRED'
            )
            OR e.occurred_at > statement_timestamp()
          )
      )
      AND COALESCE(
        (
          SELECT max(e.occurred_at)
          FROM hbce_onboarding_session_events e
          WHERE e.session_id = s.session_id
            AND e.event_type = 'SESSION_ACTIVITY'
        ),
        s.issued_at
      ) + interval '1800 seconds' >
        statement_timestamp()
  ) THEN
    RAISE EXCEPTION 'SESSION_AUTHORITY_REQUIRED';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_gate05_request_guard
BEFORE INSERT
ON hbce_ipr_v4_gate05_requests
FOR EACH ROW
EXECUTE FUNCTION hbce_gate05_guard_request();

CREATE TRIGGER hbce_gate05_request_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_v4_gate05_requests
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_append_only_mutation();

REVOKE ALL
ON hbce_ipr_v4_gate05_requests
FROM PUBLIC;

COMMIT;
