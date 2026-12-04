import "server-only";

export const RECOVERY_EXECUTION_SQL = `
WITH eligible AS (
  SELECT
    a.authorization_id,
    a.source_session_id,
    a.onboarding_id,
    a.subject_id,
    a.expires_at,
    e.event_seq,
    e.event_hash
  FROM hbce_ipr_recovery_authorizations a
  JOIN hbce_onboardings o
    ON o.onboarding_id = a.onboarding_id
   AND o.subject_id = a.subject_id
  JOIN hbce_onboarding_sessions s
    ON s.session_id = a.source_session_id
   AND s.onboarding_id = a.onboarding_id
   AND s.subject_id = a.subject_id
  JOIN hbce_ipr_v4_certificates c
    ON c.certificate_id = a.certificate01_id
   AND c.payload_sha256 = a.certificate01_sha256
   AND c.session_id = s.session_id
   AND c.onboarding_id = a.onboarding_id
   AND c.subject_id = a.subject_id
   AND c.gate_number = 1
  CROSS JOIN LATERAL (
    SELECT event_seq, event_hash
    FROM hbce_onboarding_session_events
    WHERE session_id = s.session_id
    ORDER BY event_seq DESC
    LIMIT 1
  ) e
  WHERE a.authorization_id = $1::text
    AND a.payload_sha256 = $2::text
    AND a.challenge_sha256 = $3::text
    AND a.authorization_scope =
        'CONTACT_RECONCILIATION'
    AND a.recorded_at <= $6::timestamptz
    AND a.authorized_at <= $6::timestamptz
    AND a.expires_at > statement_timestamp()
    AND a.expires_at > $6::timestamptz
    AND $6::timestamptz <= statement_timestamp()
    AND o.revocation_state = 'clear'
    AND s.issued_state = 'CONTACT_VERIFIED'
    AND NOT EXISTS (
      SELECT 1
      FROM hbce_ipr_recovery_consumptions r
      WHERE r.authorization_id = a.authorization_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM hbce_onboarding_session_events t
      WHERE t.session_id = s.session_id
        AND t.event_type IN (
          'SESSION_ROTATED',
          'SESSION_REVOKED',
          'SESSION_EXPIRED'
        )
    )
),
rotated AS (
  INSERT INTO hbce_onboarding_session_events (
    event_id,
    session_id,
    event_seq,
    event_type,
    previous_event_hash,
    event_hash,
    event_payload_sha256,
    occurred_at,
    created_at
  )
  SELECT
    $7::text,
    source_session_id,
    event_seq + 1,
    'SESSION_ROTATED',
    event_hash,
    encode(
      sha256(
        convert_to(
          'HBCE_SESSION_EVENT_HASH_V1'
          || chr(10)
          || (event_seq + 1)::text
          || chr(10)
          || event_hash
          || chr(10)
          || $8::text,
          'UTF8'
        )
      ),
      'hex'
    ),
    $8::text,
    $6::timestamptz,
    $6::timestamptz
  FROM eligible
  RETURNING session_id
),
successor AS (
  INSERT INTO hbce_onboarding_sessions (
    session_id,
    onboarding_id,
    subject_id,
    token_sha256,
    issued_state,
    issued_at,
    absolute_expires_at,
    rotated_from_session_id,
    created_at
  )
  SELECT
    $4::text,
    e.onboarding_id,
    e.subject_id,
    $5::text,
    'STARTED',
    $6::timestamptz,
    e.expires_at,
    e.source_session_id,
    $6::timestamptz
  FROM eligible e
  JOIN rotated r
    ON r.session_id = e.source_session_id
  RETURNING *
),
created AS (
  INSERT INTO hbce_onboarding_session_events (
    event_id,
    session_id,
    event_seq,
    event_type,
    previous_event_hash,
    event_hash,
    event_payload_sha256,
    occurred_at,
    created_at
  )
  SELECT
    $9::text,
    session_id,
    0,
    'SESSION_CREATED',
    NULL,
    encode(
      sha256(
        convert_to(
          'HBCE_SESSION_EVENT_HASH_V1'
          || chr(10)
          || '0'
          || chr(10)
          || 'GENESIS'
          || chr(10)
          || $10::text,
          'UTF8'
        )
      ),
      'hex'
    ),
    $10::text,
    $6::timestamptz,
    $6::timestamptz
  FROM successor
  RETURNING session_id
),
consumed AS (
  INSERT INTO hbce_ipr_recovery_consumptions (
    consumption_id,
    authorization_id,
    recovery_session_id
  )
  SELECT
    $11::text,
    e.authorization_id,
    s.session_id
  FROM eligible e
  JOIN successor s
    ON s.rotated_from_session_id =
       e.source_session_id
  JOIN created c
    ON c.session_id = s.session_id
  RETURNING recovery_session_id
)
SELECT s.*
FROM successor s
JOIN consumed c
  ON c.recovery_session_id = s.session_id
`;
