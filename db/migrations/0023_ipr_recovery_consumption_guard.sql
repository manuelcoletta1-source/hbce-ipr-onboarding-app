BEGIN;

CREATE FUNCTION hbce_recovery_consumption_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN

  IF NEW.consumed_at > statement_timestamp() THEN
    RAISE EXCEPTION
      'RECOVERY_CONSUMPTION_TIME_INVALID';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_recovery_authorizations a
    JOIN hbce_onboardings o
      ON o.onboarding_id = a.onboarding_id
      AND o.subject_id = a.subject_id
    JOIN hbce_onboarding_sessions s
      ON s.session_id = NEW.recovery_session_id
      AND s.onboarding_id = a.onboarding_id
      AND s.subject_id = a.subject_id
    JOIN hbce_ipr_v4_certificates c
      ON c.certificate_id = a.certificate01_id
      AND c.payload_sha256 = a.certificate01_sha256
      AND c.onboarding_id = a.onboarding_id
      AND c.subject_id = a.subject_id
      AND c.session_id = a.source_session_id
      AND c.gate_number = 1
    WHERE a.authorization_id =
          NEW.authorization_id
      AND a.authorization_scope =
          'CONTACT_RECONCILIATION'
      AND a.recorded_at <= NEW.consumed_at
      AND a.authorized_at <= NEW.consumed_at
      AND a.expires_at > statement_timestamp()
      AND a.expires_at > NEW.consumed_at
      AND o.revocation_state = 'clear'
      AND s.issued_state = 'STARTED'
      AND s.rotated_from_session_id =
          a.source_session_id
      AND s.session_id <> a.source_session_id
      AND s.issued_at >= a.recorded_at
      AND s.issued_at <= NEW.consumed_at
      AND s.absolute_expires_at >
          statement_timestamp()
      AND NOT EXISTS (
        SELECT 1
        FROM hbce_onboarding_session_events e
        WHERE e.session_id = s.session_id
          AND e.event_type IN (
            'SESSION_ROTATED',
            'SESSION_REVOKED',
            'SESSION_EXPIRED'
          )
      )
  ) THEN
    RAISE EXCEPTION
      'RECOVERY_CONSUMPTION_BINDING_INVALID';
  END IF;

  RETURN NEW;

END;
$$;

CREATE TRIGGER hbce_recovery_consumption_guard
BEFORE INSERT
ON hbce_ipr_recovery_consumptions
FOR EACH ROW
EXECUTE FUNCTION hbce_recovery_consumption_guard();

COMMIT;
