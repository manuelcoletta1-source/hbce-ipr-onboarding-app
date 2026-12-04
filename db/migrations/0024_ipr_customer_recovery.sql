BEGIN;

CREATE TABLE hbce_ipr_customer_recovery_requests (
    request_id text PRIMARY KEY,

    onboarding_id text NOT NULL,
    subject_id text NOT NULL,

    certificate_id text NOT NULL
        REFERENCES hbce_ipr_v4_certificates(certificate_id),

    certificate_sha256 text NOT NULL
        CHECK (certificate_sha256 ~ '^[0-9a-f]{64}$'),

    request_token_sha256 text NOT NULL UNIQUE
        CHECK (request_token_sha256 ~ '^[0-9a-f]{64}$'),

    requested_at timestamptz NOT NULL
        DEFAULT statement_timestamp(),

    expires_at timestamptz NOT NULL,

    CHECK (
        expires_at > requested_at
        AND expires_at <=
            requested_at + interval '24 hours'
    ),

    FOREIGN KEY (onboarding_id, subject_id)
        REFERENCES hbce_onboardings(
            onboarding_id, subject_id
        )
);

CREATE TABLE hbce_ipr_customer_recovery_events (
    event_id text PRIMARY KEY,

    request_id text NOT NULL
        REFERENCES hbce_ipr_customer_recovery_requests(
            request_id
        ),

    sequence_number integer NOT NULL
        CHECK (sequence_number > 0),

    event_type text NOT NULL
        CHECK (
            event_type IN (
                'REQUEST_RECEIVED',
                'EVIDENCE_RECEIVED',
                'REVIEW_REQUIRED',
                'REVIEW_REJECTED',
                'AUTHORIZATION_REGISTERED',
                'RECOVERY_CONSUMED',
                'REQUEST_EXPIRED'
            )
        ),

    evidence_sha256 text NOT NULL
        CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),

    previous_event_sha256 text
        CHECK (
            previous_event_sha256 IS NULL
            OR previous_event_sha256 ~ '^[0-9a-f]{64}$'
        ),

    event_sha256 text NOT NULL UNIQUE
        CHECK (event_sha256 ~ '^[0-9a-f]{64}$'),

    occurred_at timestamptz NOT NULL
        DEFAULT statement_timestamp(),

    UNIQUE (request_id, sequence_number),

    CHECK (
        (sequence_number = 1
            AND previous_event_sha256 IS NULL
            AND event_type = 'REQUEST_RECEIVED')
        OR
        (sequence_number > 1
            AND previous_event_sha256 IS NOT NULL)
    )
);

CREATE INDEX hbce_customer_recovery_position_idx
ON hbce_ipr_customer_recovery_requests (
    onboarding_id,
    subject_id,
    requested_at
);

CREATE FUNCTION hbce_customer_recovery_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'CUSTOMER_RECOVERY_APPEND_ONLY';
END;
$$;

CREATE TRIGGER hbce_customer_recovery_requests_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_customer_recovery_requests
FOR EACH ROW
EXECUTE FUNCTION hbce_customer_recovery_append_only();

CREATE TRIGGER hbce_customer_recovery_events_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_customer_recovery_events
FOR EACH ROW
EXECUTE FUNCTION hbce_customer_recovery_append_only();


CREATE FUNCTION hbce_customer_recovery_request_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.requested_at > statement_timestamp()
       OR NEW.expires_at <= statement_timestamp()
    THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_TIME_DENIED';
    END IF;

    PERFORM 1
    FROM hbce_onboardings o
    WHERE o.onboarding_id = NEW.onboarding_id
      AND o.subject_id = NEW.subject_id
      AND o.revocation_state = 'clear'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_POSITION_DENIED';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM hbce_ipr_v4_certificates c
        WHERE c.certificate_id = NEW.certificate_id
          AND c.onboarding_id = NEW.onboarding_id
          AND c.subject_id = NEW.subject_id
          AND c.payload_sha256 = NEW.certificate_sha256
          AND c.gate_number = 1
          AND c.issued_at <= statement_timestamp()
    ) THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_CERTIFICATE_DENIED';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM hbce_ipr_v4_certificates c
        WHERE c.onboarding_id = NEW.onboarding_id
          AND c.subject_id = NEW.subject_id
          AND c.gate_number > 1
    ) THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_SCOPE_DENIED';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_customer_recovery_request_validation
BEFORE INSERT
ON hbce_ipr_customer_recovery_requests
FOR EACH ROW
EXECUTE FUNCTION hbce_customer_recovery_request_guard();


CREATE FUNCTION hbce_customer_recovery_event_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    r hbce_ipr_customer_recovery_requests%ROWTYPE;
    previous_event hbce_ipr_customer_recovery_events%ROWTYPE;
BEGIN
    SELECT *
    INTO r
    FROM hbce_ipr_customer_recovery_requests
    WHERE request_id = NEW.request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_REQUEST_UNKNOWN';
    END IF;

    IF NEW.occurred_at < r.requested_at
       OR NEW.occurred_at > statement_timestamp()
       OR NEW.occurred_at >= r.expires_at
       OR r.expires_at <= statement_timestamp()
    THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_EVENT_TIME_DENIED';
    END IF;

    SELECT *
    INTO previous_event
    FROM hbce_ipr_customer_recovery_events
    WHERE request_id = NEW.request_id
    ORDER BY sequence_number DESC
    LIMIT 1;

    IF NOT FOUND THEN
        IF NEW.sequence_number <> 1
           OR NEW.previous_event_sha256 IS NOT NULL
           OR NEW.event_type <> 'REQUEST_RECEIVED'
        THEN
            RAISE EXCEPTION
                'CUSTOMER_RECOVERY_GENESIS_DENIED';
        END IF;
    ELSE
        IF NEW.sequence_number <>
            previous_event.sequence_number + 1
           OR NEW.previous_event_sha256 IS DISTINCT FROM
              previous_event.event_sha256
           OR NEW.occurred_at <
              previous_event.occurred_at
        THEN
            RAISE EXCEPTION
                'CUSTOMER_RECOVERY_CHAIN_DENIED';
        END IF;

        -- Additional transitions remain disabled
        -- until their authority services are qualified.
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_TRANSITION_NOT_ENABLED';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_customer_recovery_event_validation
BEFORE INSERT
ON hbce_ipr_customer_recovery_events
FOR EACH ROW
EXECUTE FUNCTION hbce_customer_recovery_event_guard();


CREATE FUNCTION hbce_customer_recovery_genesis_required()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM hbce_ipr_customer_recovery_events e
        WHERE e.request_id = NEW.request_id
          AND e.sequence_number = 1
          AND e.event_type = 'REQUEST_RECEIVED'
    ) THEN
        RAISE EXCEPTION
            'CUSTOMER_RECOVERY_GENESIS_REQUIRED';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER
    hbce_customer_recovery_atomic_genesis
AFTER INSERT
ON hbce_ipr_customer_recovery_requests
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION
    hbce_customer_recovery_genesis_required();


COMMIT;
