-- HBCE-CIRCUIT-001 / C04-G3
-- Private identity declaration custody.
-- Candidate migration.
-- Does not establish verified identity or issuance authority.

BEGIN;

CREATE TABLE hbce_ipr_identity_declarations (
  record_id text PRIMARY KEY,

  subject_id text NOT NULL,
  onboarding_id text NOT NULL,
  session_id text NOT NULL,

  request_id text NOT NULL,

  contract_version text NOT NULL
    DEFAULT '0.1',

  envelope_version text NOT NULL
    DEFAULT 'HBCE-IPR-PRIVATE-ENVELOPE-1.0',

  algorithm text NOT NULL
    DEFAULT 'AES-256-GCM',

  key_id text NOT NULL,

  nonce text NOT NULL,
  ciphertext text NOT NULL,
  auth_tag text NOT NULL,
  ciphertext_sha256 text NOT NULL,

  assurance_state text NOT NULL
    DEFAULT 'UNVERIFIED',

  source_proof_verified boolean NOT NULL
    DEFAULT false,

  identity_verified boolean NOT NULL
    DEFAULT false,

  ipr_issuance_authorized boolean NOT NULL
    DEFAULT false,

  runtime_authorized boolean NOT NULL
    DEFAULT false,

  created_at timestamptz NOT NULL
    DEFAULT statement_timestamp(),

  CONSTRAINT hbce_identity_declaration_subject_fk
    FOREIGN KEY (onboarding_id, subject_id)
    REFERENCES hbce_onboardings(
      onboarding_id,
      subject_id
    ),

  CONSTRAINT hbce_identity_declaration_session_fk
    FOREIGN KEY (
      session_id,
      onboarding_id,
      subject_id
    )
    REFERENCES hbce_onboarding_sessions(
      session_id,
      onboarding_id,
      subject_id
    ),

  CONSTRAINT hbce_identity_declaration_request_unique
    UNIQUE (onboarding_id, request_id),

  CONSTRAINT hbce_identity_declaration_nonce_unique
    UNIQUE (key_id, nonce),

  CONSTRAINT hbce_identity_declaration_record_format
    CHECK (
      length(record_id) BETWEEN 1 AND 160
      AND record_id !~ '[^A-Za-z0-9._:-]'
    ),

  CONSTRAINT hbce_identity_declaration_request_format
    CHECK (
      length(request_id) BETWEEN 1 AND 160
      AND request_id !~ '[^A-Za-z0-9._:-]'
    ),

  CONSTRAINT hbce_identity_declaration_key_format
    CHECK (
      length(key_id) BETWEEN 1 AND 160
      AND key_id !~ '[^A-Za-z0-9._:-]'
    ),

  CONSTRAINT hbce_identity_declaration_contract
    CHECK (contract_version = '0.1'),

  CONSTRAINT hbce_identity_declaration_profile
    CHECK (
      envelope_version =
        'HBCE-IPR-PRIVATE-ENVELOPE-1.0'
      AND algorithm = 'AES-256-GCM'
    ),

  CONSTRAINT hbce_identity_declaration_nonce_format
    CHECK (
      length(nonce) = 16
      AND nonce !~ '[^A-Za-z0-9_-]'
    ),

  CONSTRAINT hbce_identity_declaration_tag_format
    CHECK (
      length(auth_tag) = 22
      AND auth_tag !~ '[^A-Za-z0-9_-]'
      AND right(auth_tag, 1) IN ('A','Q','g','w')
    ),

  CONSTRAINT hbce_identity_declaration_ciphertext_format
    CHECK (
      length(ciphertext) BETWEEN 2 AND 10923
      AND ciphertext !~ '[^A-Za-z0-9_-]'
      AND length(ciphertext) % 4 <> 1
    ),

  CONSTRAINT hbce_identity_declaration_digest_format
    CHECK (
      length(ciphertext_sha256) = 64
      AND ciphertext_sha256 !~ '[^0-9a-f]'
    ),

  CONSTRAINT hbce_identity_declaration_no_authority
    CHECK (
      assurance_state = 'UNVERIFIED'
      AND source_proof_verified = false
      AND identity_verified = false
      AND ipr_issuance_authorized = false
      AND runtime_authorized = false
    )
);

CREATE INDEX hbce_identity_declaration_subject_idx
ON hbce_ipr_identity_declarations(
  subject_id,
  onboarding_id,
  created_at DESC
);

CREATE FUNCTION hbce_identity_declaration_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION
      'Identity declaration replacement is forbidden';
  END IF;

  RETURN OLD;
END;
$$;

CREATE TRIGGER hbce_identity_declaration_no_update
BEFORE UPDATE
ON hbce_ipr_identity_declarations
FOR EACH ROW
EXECUTE FUNCTION hbce_identity_declaration_guard();

REVOKE ALL
ON hbce_ipr_identity_declarations
FROM PUBLIC;

COMMIT;
