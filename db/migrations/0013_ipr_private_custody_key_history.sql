BEGIN;

LOCK TABLE hbce_ipr_private_custody_keys
IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM hbce_ipr_private_custody_keys
  ) THEN
    RAISE EXCEPTION
      'CUSTODY_KEY_HISTORY_REQUIRES_EMPTY_REGISTRY';
  END IF;
END;
$$;

CREATE TABLE hbce_ipr_private_custody_key_events (
  key_id text NOT NULL,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,

  revision bigint NOT NULL,
  previous_revision bigint,

  event_type text NOT NULL,
  previous_state text,
  resulting_state text NOT NULL,

  recorded_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  PRIMARY KEY (key_id, revision),

  CONSTRAINT custody_key_event_scope
    FOREIGN KEY (
      key_id, onboarding_id, subject_id
    )
    REFERENCES hbce_ipr_private_custody_keys (
      key_id, onboarding_id, subject_id
    ),

  CONSTRAINT custody_key_event_predecessor
    FOREIGN KEY (
      key_id, previous_revision
    )
    REFERENCES hbce_ipr_private_custody_key_events (
      key_id, revision
    ),

  CONSTRAINT custody_key_event_time
    CHECK (isfinite(recorded_at)),

  CONSTRAINT custody_key_event_transition
    CHECK (
      (
        revision = 0
        AND previous_revision IS NULL
        AND event_type = 'KEY_CREATED'
        AND previous_state IS NULL
        AND resulting_state = 'ACTIVE'
      )
      OR
      (
        revision > 0
        AND previous_revision IS NOT NULL
        AND previous_revision = revision - 1
        AND event_type = 'KEY_STATE_CHANGED'
        AND previous_state IS NOT NULL
        AND (
          (
            previous_state = 'ACTIVE'
            AND resulting_state IN (
              'SUSPENDED', 'REVOKED', 'RETIRED'
            )
          )
          OR
          (
            previous_state = 'SUSPENDED'
            AND resulting_state IN (
              'REVOKED', 'RETIRED'
            )
          )
        )
      )
    )
);

CREATE FUNCTION hbce_guard_ipr_custody_key_initial()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.key_state IS DISTINCT FROM 'ACTIVE'
    OR NEW.revision IS DISTINCT FROM 0
  THEN
    RAISE EXCEPTION
      'CUSTODY_KEY_INVALID_INITIAL_STATE';
  END IF;

  NEW.created_at := statement_timestamp();
  NEW.updated_at := NEW.created_at;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_ipr_custody_key_initial_guard
BEFORE INSERT
ON hbce_ipr_private_custody_keys
FOR EACH ROW
EXECUTE FUNCTION hbce_guard_ipr_custody_key_initial();

CREATE FUNCTION hbce_record_ipr_custody_key_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN

    INSERT INTO hbce_ipr_private_custody_key_events (
      key_id,
      onboarding_id,
      subject_id,
      revision,
      previous_revision,
      event_type,
      previous_state,
      resulting_state
    )
    VALUES (
      NEW.key_id,
      NEW.onboarding_id,
      NEW.subject_id,
      0,
      NULL,
      'KEY_CREATED',
      NULL,
      NEW.key_state
    );

  ELSIF TG_OP = 'UPDATE' THEN

    INSERT INTO hbce_ipr_private_custody_key_events (
      key_id,
      onboarding_id,
      subject_id,
      revision,
      previous_revision,
      event_type,
      previous_state,
      resulting_state
    )
    VALUES (
      NEW.key_id,
      NEW.onboarding_id,
      NEW.subject_id,
      NEW.revision,
      OLD.revision,
      'KEY_STATE_CHANGED',
      OLD.key_state,
      NEW.key_state
    );

  ELSE
    RAISE EXCEPTION
      'CUSTODY_KEY_EVENT_OPERATION_DENIED';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_ipr_custody_key_event_writer
AFTER INSERT OR UPDATE
ON hbce_ipr_private_custody_keys
FOR EACH ROW
EXECUTE FUNCTION hbce_record_ipr_custody_key_event();

CREATE FUNCTION hbce_guard_ipr_custody_key_event_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_revision bigint;
  current_state text;
  predecessor_state text;
BEGIN
  IF pg_trigger_depth() <> 2 THEN
    RAISE EXCEPTION
      'CUSTODY_KEY_DIRECT_EVENT_INSERT_DENIED';
  END IF;

  SELECT revision, key_state
  INTO current_revision, current_state
  FROM hbce_ipr_private_custody_keys
  WHERE key_id = NEW.key_id
    AND onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id;

  IF NOT FOUND
    OR current_revision IS DISTINCT FROM NEW.revision
    OR current_state IS DISTINCT FROM NEW.resulting_state
  THEN
    RAISE EXCEPTION
      'CUSTODY_KEY_EVENT_STATE_MISMATCH';
  END IF;

  IF NEW.revision > 0 THEN
    SELECT resulting_state
    INTO predecessor_state
    FROM hbce_ipr_private_custody_key_events
    WHERE key_id = NEW.key_id
      AND revision = NEW.previous_revision;

    IF NOT FOUND
      OR predecessor_state IS DISTINCT FROM NEW.previous_state
    THEN
      RAISE EXCEPTION
        'CUSTODY_KEY_EVENT_PREDECESSOR_MISMATCH';
    END IF;
  END IF;

  NEW.recorded_at := statement_timestamp();

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_ipr_custody_key_event_insert_guard
BEFORE INSERT
ON hbce_ipr_private_custody_key_events
FOR EACH ROW
EXECUTE FUNCTION hbce_guard_ipr_custody_key_event_insert();

CREATE FUNCTION hbce_reject_ipr_custody_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'CUSTODY_KEY_HISTORY_MUTATION_DENIED';
END;
$$;

CREATE TRIGGER hbce_ipr_custody_key_event_immutable
BEFORE UPDATE OR DELETE
ON hbce_ipr_private_custody_key_events
FOR EACH ROW
EXECUTE FUNCTION hbce_reject_ipr_custody_history_mutation();

CREATE TRIGGER hbce_ipr_custody_key_event_no_truncate
BEFORE TRUNCATE
ON hbce_ipr_private_custody_key_events
FOR EACH STATEMENT
EXECUTE FUNCTION hbce_reject_ipr_custody_history_mutation();

CREATE TRIGGER hbce_ipr_custody_key_registry_no_truncate
BEFORE TRUNCATE
ON hbce_ipr_private_custody_keys
FOR EACH STATEMENT
EXECUTE FUNCTION hbce_reject_ipr_custody_history_mutation();

REVOKE ALL
ON hbce_ipr_private_custody_key_events
FROM PUBLIC;

REVOKE TRUNCATE
ON hbce_ipr_private_custody_keys
FROM PUBLIC;

COMMIT;
