BEGIN;

CREATE TABLE hbce_ipr_private_custody_keys (
  key_id text PRIMARY KEY,

  subject_id text NOT NULL,
  onboarding_id text NOT NULL,

  profile text NOT NULL
    DEFAULT 'HBCE-IPR-CUSTODY-KEY-1.0',

  algorithm text NOT NULL
    DEFAULT 'AES-256-GCM',

  purpose text NOT NULL
    DEFAULT 'IPR_PRIVATE_IDENTITY_CUSTODY',

  environment text NOT NULL
    DEFAULT 'LOCAL_TEST',

  material_reference text NOT NULL UNIQUE,

  key_state text NOT NULL DEFAULT 'ACTIVE',

  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,

  revision bigint NOT NULL DEFAULT 0,

  created_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  updated_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CONSTRAINT custody_key_subject_binding
    FOREIGN KEY (onboarding_id, subject_id)
    REFERENCES hbce_onboardings (
      onboarding_id,
      subject_id
    ),

  CONSTRAINT custody_key_scope_unique
    UNIQUE (key_id, onboarding_id, subject_id),

  CONSTRAINT custody_key_id_format
    CHECK (
      length(key_id) BETWEEN 1 AND 160
      AND key_id !~ '[^A-Za-z0-9._:-]'
    ),

  CONSTRAINT custody_key_reference_format
    CHECK (
      length(material_reference) BETWEEN 1 AND 160
      AND material_reference ~ '^ref:[A-Za-z0-9._:-]+$'
      AND material_reference !~ '[^A-Za-z0-9._:-]'
    ),

  CONSTRAINT custody_key_profile
    CHECK (profile = 'HBCE-IPR-CUSTODY-KEY-1.0'),

  CONSTRAINT custody_key_algorithm
    CHECK (algorithm = 'AES-256-GCM'),

  CONSTRAINT custody_key_purpose
    CHECK (purpose = 'IPR_PRIVATE_IDENTITY_CUSTODY'),

  CONSTRAINT custody_key_environment
    CHECK (environment = 'LOCAL_TEST'),

  CONSTRAINT custody_key_state
    CHECK (
      key_state IN (
        'ACTIVE',
        'SUSPENDED',
        'RETIRED',
        'REVOKED'
      )
    ),

  CONSTRAINT custody_key_validity
    CHECK (
      isfinite(valid_from)
      AND isfinite(valid_until)
      AND valid_until > valid_from
    ),

  CONSTRAINT custody_key_revision
    CHECK (revision >= 0),

  CONSTRAINT custody_key_timestamps
    CHECK (
      isfinite(created_at)
      AND isfinite(updated_at)
      AND updated_at >= created_at
    )
);

CREATE INDEX hbce_ipr_custody_key_scope_idx
ON hbce_ipr_private_custody_keys (
  onboarding_id,
  subject_id,
  key_state
);

CREATE FUNCTION hbce_guard_ipr_custody_key()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CUSTODY_KEY_DELETE_DENIED';
  END IF;

  IF NEW.key_id IS DISTINCT FROM OLD.key_id
    OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
    OR NEW.onboarding_id IS DISTINCT FROM OLD.onboarding_id
    OR NEW.profile IS DISTINCT FROM OLD.profile
    OR NEW.algorithm IS DISTINCT FROM OLD.algorithm
    OR NEW.purpose IS DISTINCT FROM OLD.purpose
    OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.material_reference IS DISTINCT FROM OLD.material_reference
    OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
    OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'CUSTODY_KEY_IMMUTABLE_BINDING';
  END IF;

  IF OLD.key_state IN ('RETIRED', 'REVOKED') THEN
    RAISE EXCEPTION 'CUSTODY_KEY_TERMINAL_STATE';
  END IF;

  IF NEW.key_state = OLD.key_state THEN
    RAISE EXCEPTION 'CUSTODY_KEY_TRANSITION_REQUIRED';
  END IF;

  IF NOT (
    (
      OLD.key_state = 'ACTIVE'
      AND NEW.key_state IN (
        'SUSPENDED', 'RETIRED', 'REVOKED'
      )
    )
    OR
    (
      OLD.key_state = 'SUSPENDED'
      AND NEW.key_state IN (
        'RETIRED', 'REVOKED'
      )
    )
  ) THEN
    RAISE EXCEPTION 'CUSTODY_KEY_TRANSITION_DENIED';
  END IF;

  IF NEW.revision <> OLD.revision + 1 THEN
    RAISE EXCEPTION 'CUSTODY_KEY_REVISION_CONFLICT';
  END IF;

  NEW.updated_at := statement_timestamp();

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_ipr_custody_key_guard
BEFORE UPDATE OR DELETE
ON hbce_ipr_private_custody_keys
FOR EACH ROW
EXECUTE FUNCTION hbce_guard_ipr_custody_key();

REVOKE ALL
ON hbce_ipr_private_custody_keys
FROM PUBLIC;

COMMIT;
