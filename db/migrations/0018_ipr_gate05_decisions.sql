BEGIN;

CREATE TABLE hbce_ipr_v4_gate05_decisions (
  decision_id text PRIMARY KEY,

  request_id text NOT NULL UNIQUE
    REFERENCES hbce_ipr_v4_gate05_requests(request_id),

  operator_key_id text NOT NULL,

  decision text NOT NULL
    CHECK (decision IN ('APPROVE', 'REJECT')),

  identity_verified boolean NOT NULL,

  identity_evidence_sha256 text NOT NULL
    CHECK (
      identity_evidence_sha256 ~ '^[0-9a-f]{64}$'
    ),

  payload_sha256 text NOT NULL UNIQUE
    CHECK (
      payload_sha256 ~ '^[0-9a-f]{64}$'
    ),

  signature text NOT NULL
    CHECK (
      signature ~ '^[A-Za-z0-9_-]{86}$'
    ),

  decided_at timestamptz NOT NULL,

  recorded_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CHECK (recorded_at >= decided_at),

  CHECK (
    (decision = 'APPROVE' AND identity_verified)
    OR
    (decision = 'REJECT' AND NOT identity_verified)
  )
);

CREATE FUNCTION hbce_gate05_guard_decision()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_gate05_requests r
    JOIN hbce_onboardings o
      ON o.onboarding_id = r.onboarding_id
      AND o.subject_id = r.subject_id
    WHERE r.request_id = NEW.request_id
      AND r.policy_accepted = true
      AND r.requested_at <= NEW.decided_at
      AND o.revocation_state = 'clear'
  ) THEN
    RAISE EXCEPTION
      'GATE05_DECISION_BINDING_INVALID';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_gate05_decision_guard
BEFORE INSERT
ON hbce_ipr_v4_gate05_decisions
FOR EACH ROW
EXECUTE FUNCTION hbce_gate05_guard_decision();

CREATE TRIGGER hbce_gate05_decision_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_v4_gate05_decisions
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_append_only_mutation();

REVOKE ALL
ON hbce_ipr_v4_gate05_decisions
FROM PUBLIC;

COMMIT;
