import "server-only";

export const ATOMIC_LOCK_ONBOARDING_SQL = `
SELECT onboarding_id, subject_id
FROM hbce_onboardings
WHERE onboarding_id = $1
  AND subject_id = $2
FOR UPDATE
`;

export const ATOMIC_LOCK_SESSION_SQL = `
SELECT session_id
FROM hbce_onboarding_sessions
WHERE session_id = $1
  AND onboarding_id = $2
  AND subject_id = $3
FOR UPDATE
`;

export const ATOMIC_LOCK_KEY_SQL = `
SELECT key_id, onboarding_id, subject_id
FROM hbce_ipr_private_custody_keys
WHERE key_id = $1
  AND onboarding_id = $2
  AND subject_id = $3
FOR UPDATE
`;

export const ATOMIC_INSERT_PRIVATE_DECLARATION_SQL = `
WITH authority_time AS MATERIALIZED (
  SELECT statement_timestamp() AS now_at
),
eligible AS (
  SELECT
    s.session_id,
    s.onboarding_id,
    s.subject_id
  FROM hbce_onboarding_sessions s
  JOIN hbce_onboardings o
    ON o.onboarding_id = s.onboarding_id
   AND o.subject_id = s.subject_id
  CROSS JOIN authority_time t
  WHERE s.session_id = $1
    AND EXISTS (
      SELECT 1
      FROM hbce_ipr_private_custody_keys k
      JOIN hbce_ipr_private_custody_key_events e
        ON e.key_id = k.key_id
       AND e.onboarding_id = k.onboarding_id
       AND e.subject_id = k.subject_id
       AND e.revision = k.revision
       AND e.resulting_state = k.key_state
      WHERE k.key_id = $6
        AND k.onboarding_id = s.onboarding_id
        AND k.subject_id = s.subject_id
        AND k.profile = 'HBCE-IPR-CUSTODY-KEY-1.0'
        AND k.algorithm = 'AES-256-GCM'
        AND k.purpose = 'IPR_PRIVATE_IDENTITY_CUSTODY'
        AND k.environment = 'LOCAL_TEST'
        AND k.key_state = 'ACTIVE'
        AND k.valid_from <= statement_timestamp()
        AND k.valid_until > statement_timestamp()
        AND k.valid_from =
          date_trunc('milliseconds', k.valid_from)
        AND k.valid_until =
          date_trunc('milliseconds', k.valid_until)
    )
    AND s.onboarding_id = $2
    AND s.subject_id = $3
    AND s.issued_state = 'CONTACT_VERIFIED'
    AND o.revocation_state = 'clear'
    AND s.issued_at <= t.now_at
    AND s.absolute_expires_at > t.now_at
    AND EXISTS (
      SELECT 1
      FROM hbce_onboarding_session_events e
      WHERE e.session_id = s.session_id
        AND e.event_seq = 0
        AND e.event_type = 'SESSION_CREATED'
    )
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
          OR e.occurred_at > t.now_at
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
    ) + interval '1800 seconds' > t.now_at
)
INSERT INTO hbce_ipr_identity_declarations (
  envelope_version,
  record_id,
  subject_id,
  onboarding_id,
  session_id,
  request_id,
  key_id,
  nonce,
  ciphertext,
  auth_tag,
  ciphertext_sha256
)
SELECT
  'HBCE-IPR-PRIVATE-ENVELOPE-1.1', $4,
  subject_id,
  onboarding_id,
  session_id,
  $5,
  $6,
  $7,
  $8,
  $9,
  $10
FROM eligible
ON CONFLICT DO NOTHING
RETURNING
  record_id,
  subject_id,
  onboarding_id,
  session_id,
  request_id,
  key_id,
  ciphertext_sha256,
  identity_verified,
  source_proof_verified,
  ipr_issuance_authorized,
  runtime_authorized
`;


export const PRIVATE_CUSTODY_ATOMIC_LOCK_ORDER =
  Object.freeze([
    "ONBOARDING",
    "SESSION",
    "KEY",
    "DECLARATION"
  ] as const);
