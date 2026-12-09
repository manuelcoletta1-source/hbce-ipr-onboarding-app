import "server-only";

import { neon } from "@neondatabase/serverless";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

export type IprV4ContactEvidence = {
  emailEventHash: string;
  phoneEventHash: string;
  contactEventHash: string;
  rotationEventHash: string;
  genesisEventHash: string;
};

export type IprV4EvidenceQuery = (
  query: string,
  parameters: readonly string[]
) => Promise<readonly Record<string, unknown>[]>;

const CONTACT_EVIDENCE_SQL = `
SELECT
  e.event_hash AS email_event_hash,
  f.event_hash AS phone_event_hash,
  c.event_hash AS contact_event_hash,
  r.event_hash AS rotation_event_hash,
  g.event_hash AS genesis_event_hash

FROM hbce_onboarding_sessions AS s

JOIN hbce_onboardings AS o
  ON o.onboarding_id = s.onboarding_id
  AND o.subject_id = s.subject_id

JOIN hbce_onboarding_sessions AS p
  ON p.session_id = s.rotated_from_session_id
  AND p.onboarding_id = s.onboarding_id
  AND p.subject_id = s.subject_id

JOIN hbce_onboarding_session_events AS e
  ON e.session_id = p.session_id
  AND e.event_type = 'EMAIL_VERIFIED'

JOIN hbce_onboarding_session_events AS f
  ON f.session_id = p.session_id
  AND f.event_type = 'PHONE_VERIFIED'

JOIN hbce_onboarding_session_events AS c
  ON c.session_id = p.session_id
  AND c.event_type = 'CONTACT_VERIFIED'

JOIN hbce_onboarding_session_events AS r
  ON r.session_id = p.session_id
  AND r.event_type = 'SESSION_ROTATED'

JOIN hbce_onboarding_session_events AS g
  ON g.session_id = s.session_id
  AND g.event_type = 'SESSION_CREATED'
  AND g.event_seq = 0

WHERE s.session_id = $1
  AND s.onboarding_id = $2
  AND s.subject_id = $3

  AND s.issued_state = 'CONTACT_VERIFIED'
  AND p.issued_state = 'STARTED'
  AND o.revocation_state = 'clear'

  AND s.absolute_expires_at > CURRENT_TIMESTAMP

  AND e.event_seq < c.event_seq
  AND f.event_seq < c.event_seq
  AND c.event_seq < r.event_seq

  AND r.event_seq = c.event_seq + 1
  AND r.previous_event_hash = c.event_hash

  AND c.occurred_at = s.issued_at
  AND r.occurred_at = s.issued_at
  AND g.occurred_at = s.issued_at

  AND NOT EXISTS (
    SELECT 1
    FROM hbce_onboarding_session_events AS x

    LEFT JOIN hbce_onboarding_session_events AS prev
      ON prev.session_id = x.session_id
      AND prev.event_seq = x.event_seq - 1

    WHERE x.session_id IN (
      s.session_id,
      p.session_id
    )
    AND (
      (
        x.event_seq = 0
        AND (
          x.previous_event_hash IS NOT NULL
          OR x.event_type <> 'SESSION_CREATED'
        )
      )
      OR
      (
        x.event_seq > 0
        AND (
          prev.event_hash IS NULL
          OR x.previous_event_hash
             IS DISTINCT FROM prev.event_hash
          OR x.event_type = 'SESSION_CREATED'
        )
      )
      OR
      x.event_hash IS DISTINCT FROM
        encode(
          sha256(
            convert_to(
              'HBCE_SESSION_EVENT_HASH_V1'
              || chr(10)
              || x.event_seq::text
              || chr(10)
              || COALESCE(
                x.previous_event_hash,
                'GENESIS'
              )
              || chr(10)
              || x.event_payload_sha256,
              'UTF8'
            )
          ),
          'hex'
        )
    )
  )


  AND e.occurred_at <= c.occurred_at
  AND f.occurred_at <= c.occurred_at
  AND c.occurred_at <= r.occurred_at

  AND NOT EXISTS (
    SELECT 1
    FROM hbce_onboarding_session_events AS t
    WHERE t.session_id = s.session_id
      AND t.event_type IN (
        'SESSION_REVOKED',
        'SESSION_EXPIRED',
        'SESSION_ROTATED'
      )
  )

  AND NOT EXISTS (
    SELECT 1
    FROM hbce_onboarding_session_events AS t
    WHERE t.session_id = p.session_id
      AND t.event_type IN (
        'SESSION_REVOKED',
        'SESSION_EXPIRED'
      )
  )

LIMIT 2
`;

function validHash(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{64}$/.test(value)
  );
}

function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value === value.trim()
  );
}

export async function readIprV4ContactEvidence(
  authority: OnboardingSessionAuthority,
  query?: IprV4EvidenceQuery
): Promise<IprV4ContactEvidence | null> {
  if (
    authority.issuedState !== "CONTACT_VERIFIED" ||
    !validId(authority.sessionId) ||
    !validId(authority.onboardingId) ||
    !validId(authority.subjectId)
  ) {
    return null;
  }

  let execute = query;

  if (!execute) {
    const url = process.env.DATABASE_URL;

    if (!url) {
      throw new Error(
        "Canonical evidence dependency unavailable"
      );
    }

    const sql = neon(url);

    execute = async (statement, parameters) =>
      await sql.query(
        statement,
        [...parameters]
      ) as readonly Record<string, unknown>[];
  }

  const rows = await execute(
    CONTACT_EVIDENCE_SQL,
    [
      authority.sessionId,
      authority.onboardingId,
      authority.subjectId
    ]
  );

  if (rows.length !== 1) {
    return null;
  }

  const row = rows[0];

  if (!row) {
    return null;
  }

  const email = row.email_event_hash;
  const phone = row.phone_event_hash;
  const contact = row.contact_event_hash;
  const rotation = row.rotation_event_hash;
  const genesis = row.genesis_event_hash;

  if (
    !validHash(email) ||
    !validHash(phone) ||
    !validHash(contact) ||
    !validHash(rotation) ||
    !validHash(genesis)
  ) {
    return null;
  }

  if (
    new Set([
      email,
      phone,
      contact,
      rotation,
      genesis
    ]).size !== 5
  ) {
    return null;
  }

  return {
    emailEventHash: email,
    phoneEventHash: phone,
    contactEventHash: contact,
    rotationEventHash: rotation,
    genesisEventHash: genesis
  };
}
