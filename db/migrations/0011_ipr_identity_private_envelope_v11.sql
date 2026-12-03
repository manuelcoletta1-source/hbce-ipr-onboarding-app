-- HBCE-CIRCUIT-001 / C04-G6-A
-- Private envelope V1.1 candidate.
-- No implicit migration of encrypted records.
-- No identity or execution authority.

BEGIN;

LOCK TABLE hbce_ipr_identity_declarations
IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM hbce_ipr_identity_declarations
  ) THEN
    RAISE EXCEPTION
      'PRIVATE_ENVELOPE_MIGRATION_REQUIRES_EMPTY_TABLE';
  END IF;
END;
$$;

ALTER TABLE hbce_ipr_identity_declarations
  DROP CONSTRAINT hbce_identity_declaration_profile;

ALTER TABLE hbce_ipr_identity_declarations
  ALTER COLUMN envelope_version
  SET DEFAULT 'HBCE-IPR-PRIVATE-ENVELOPE-1.1';

ALTER TABLE hbce_ipr_identity_declarations
  ADD CONSTRAINT hbce_identity_declaration_profile
  CHECK (
    envelope_version =
      'HBCE-IPR-PRIVATE-ENVELOPE-1.1'
    AND algorithm = 'AES-256-GCM'
  );

ALTER TABLE hbce_ipr_identity_declarations
  DROP CONSTRAINT
    hbce_identity_declaration_ciphertext_format;

ALTER TABLE hbce_ipr_identity_declarations
  ADD CONSTRAINT
    hbce_identity_declaration_ciphertext_format
  CHECK (
    length(ciphertext) BETWEEN 2 AND 10923
    AND ciphertext !~ '[^A-Za-z0-9_-]'
    AND (
      length(ciphertext) % 4 = 0
      OR (
        length(ciphertext) % 4 = 2
        AND right(ciphertext, 1)
          IN ('A','Q','g','w')
      )
      OR (
        length(ciphertext) % 4 = 3
        AND right(ciphertext, 1)
          IN (
            'A','E','I','M',
            'Q','U','Y','c',
            'g','k','o','s',
            'w','0','4','8'
          )
      )
    )
  );

COMMIT;
