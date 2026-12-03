-- HBCE IPR 6GATE / WP02-B2
-- Candidate document custody migration.
-- Does not establish identity verification
-- or authorize certificate issuance.

BEGIN;

CREATE TABLE hbce_document_acquisitions (
  acquisition_id text PRIMARY KEY,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,

  gate_number integer NOT NULL
    CHECK (gate_number IN (2, 3)),

  status text NOT NULL DEFAULT 'STAGING'
    CHECK (status IN (
      'STAGING',
      'COMPLETE',
      'RECONCILIATION_REQUIRED'
    )),

  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,

  FOREIGN KEY (onboarding_id, subject_id)
    REFERENCES hbce_onboardings(
      onboarding_id, subject_id
    ),

  UNIQUE (
    acquisition_id,
    onboarding_id,
    subject_id
  ),

  CHECK (
    (status = 'COMPLETE'
      AND completed_at IS NOT NULL)
    OR
    (status <> 'COMPLETE'
      AND completed_at IS NULL)
  )
);

CREATE UNIQUE INDEX hbce_document_active_gate_idx
ON hbce_document_acquisitions(
  onboarding_id,
  subject_id,
  gate_number
);

CREATE TABLE hbce_document_upload_intents (
  acquisition_id text NOT NULL,
  onboarding_id text NOT NULL,
  subject_id text NOT NULL,

  side text NOT NULL
    CHECK (side IN ('FRONT', 'BACK')),

  artifact_id text NOT NULL UNIQUE,

  blob_reference text NOT NULL UNIQUE,

  sha256 text NOT NULL
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),

  mime_type text NOT NULL
    CHECK (mime_type = 'application/octet-stream'),

  size_bytes bigint NOT NULL
    CHECK (size_bytes BETWEEN 1 AND 2097152),

  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (acquisition_id, side),

  UNIQUE (acquisition_id, sha256),

  FOREIGN KEY (
    acquisition_id,
    onboarding_id,
    subject_id
  )
  REFERENCES hbce_document_acquisitions(
    acquisition_id,
    onboarding_id,
    subject_id
  ),

  CHECK (
    artifact_id ~
    '^artifact_[0-9a-f-]{36}$'
  )
);

CREATE FUNCTION hbce_document_guard_intent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_status text;
  batch_gate integer;
  required_prefix text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'DOCUMENT_INTENT_IMMUTABLE';
  END IF;

  SELECT status, gate_number
  INTO batch_status, batch_gate
  FROM hbce_document_acquisitions
  WHERE acquisition_id = NEW.acquisition_id
    AND onboarding_id = NEW.onboarding_id
    AND subject_id = NEW.subject_id
  FOR UPDATE;

  IF batch_status IS DISTINCT FROM 'STAGING' THEN
    RAISE EXCEPTION
      'DOCUMENT_BATCH_NOT_STAGING';
  END IF;

  required_prefix :=
    CASE batch_gate
      WHEN 2 THEN 'hbce-private/fiscal-document/'
      WHEN 3 THEN 'hbce-private/identity-document/'
    END;

  IF required_prefix IS NULL
    OR NEW.blob_reference !~
      ('^' || required_prefix || '[0-9a-f-]{36}$')
  THEN
    RAISE EXCEPTION
      'DOCUMENT_BLOB_PATH_INVALID';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_document_intent_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_document_upload_intents
FOR EACH ROW
EXECUTE FUNCTION hbce_document_guard_intent();

CREATE FUNCTION hbce_document_guard_completion()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  matched_count integer;
  required_kind text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION
      'DOCUMENT_BATCH_DELETE_DENIED';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'STAGING' THEN
      RAISE EXCEPTION
        'DOCUMENT_INITIAL_STATE_INVALID';
    END IF;

    IF NEW.gate_number = 3 AND NOT EXISTS (
      SELECT 1
      FROM hbce_document_acquisitions
      WHERE onboarding_id = NEW.onboarding_id
        AND subject_id = NEW.subject_id
        AND gate_number = 2
        AND status = 'COMPLETE'
    ) THEN
      RAISE EXCEPTION
        'DOCUMENT_FISCAL_GATE_REQUIRED';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.acquisition_id IS DISTINCT FROM OLD.acquisition_id
    OR NEW.onboarding_id IS DISTINCT FROM OLD.onboarding_id
    OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
    OR NEW.gate_number IS DISTINCT FROM OLD.gate_number
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION
      'DOCUMENT_BINDING_IMMUTABLE';
  END IF;

  IF OLD.status <> 'STAGING' THEN
    RAISE EXCEPTION
      'DOCUMENT_TERMINAL_STATE_IMMUTABLE';
  END IF;

  IF NEW.status NOT IN (
    'COMPLETE',
    'RECONCILIATION_REQUIRED'
  ) THEN
    RAISE EXCEPTION
      'DOCUMENT_TRANSITION_INVALID';
  END IF;

  IF NEW.status = 'COMPLETE' THEN

    required_kind :=
      CASE NEW.gate_number
        WHEN 2 THEN 'FISCAL_DOCUMENT'
        WHEN 3 THEN 'IDENTITY_DOCUMENT'
      END;

    SELECT count(*)
    INTO matched_count
    FROM hbce_document_upload_intents AS i
    JOIN hbce_private_artifacts AS a
      ON a.artifact_id = i.artifact_id
      AND a.subject_id = i.subject_id
      AND a.onboarding_id = i.onboarding_id
      AND a.blob_reference = i.blob_reference
      AND a.sha256 = i.sha256
      AND a.mime_type = i.mime_type
      AND a.size_bytes = i.size_bytes
      AND a.artifact_kind = required_kind
    WHERE i.acquisition_id = NEW.acquisition_id
      AND i.subject_id = NEW.subject_id
      AND i.onboarding_id = NEW.onboarding_id;

    IF matched_count <> 2 THEN
      RAISE EXCEPTION
        'DOCUMENT_EVIDENCE_INCOMPLETE';
    END IF;

  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_document_completion_guard
BEFORE INSERT OR UPDATE OR DELETE
ON hbce_document_acquisitions
FOR EACH ROW
EXECUTE FUNCTION hbce_document_guard_completion();

REVOKE ALL
ON hbce_document_acquisitions
FROM PUBLIC;

REVOKE ALL
ON hbce_document_upload_intents
FROM PUBLIC;

CREATE FUNCTION hbce_document_guard_artifact_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM hbce_document_upload_intents
    WHERE artifact_id = OLD.artifact_id
  ) THEN
    RAISE EXCEPTION
      'DOCUMENT_ARTIFACT_MUTATION_DENIED';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hbce_document_artifact_mutation_guard
BEFORE UPDATE OR DELETE
ON hbce_private_artifacts
FOR EACH ROW
EXECUTE FUNCTION hbce_document_guard_artifact_mutation();

COMMIT;
