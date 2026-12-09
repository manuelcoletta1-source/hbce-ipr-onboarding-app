import "server-only";

import { neon } from "@neondatabase/serverless";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

type ReadinessQuery = (
  sql: string,
  parameters: readonly string[]
) => Promise<readonly Record<string, unknown>[]>;

const READINESS_SQL = `
SELECT EXISTS (
  SELECT 1

  FROM hbce_onboarding_sessions AS s

  JOIN hbce_onboardings AS o
    ON o.onboarding_id = s.onboarding_id
    AND o.subject_id = s.subject_id

  WHERE s.session_id = $1
    AND s.onboarding_id = $2
    AND s.subject_id = $3

    AND s.issued_state = 'STARTED'
    AND o.revocation_state = 'clear'

    AND s.absolute_expires_at > CURRENT_TIMESTAMP

    AND NOT EXISTS (
      SELECT 1
      FROM hbce_onboarding_session_events AS e

      WHERE e.session_id = s.session_id
        AND e.event_type IN (
          'SESSION_ROTATED',
          'SESSION_REVOKED',
          'SESSION_EXPIRED',
          'CONTACT_VERIFIED'
        )
    )
) AS intake_available
`;

/**
 * Readiness for contact intake only.
 *
 * Requires fresh server-authenticated authority.
 * Never authorizes identity collection, certification
 * or runtime execution.
 */
export async function readIprV4IntakeReadiness(
  authority: OnboardingSessionAuthority,
  query?: ReadinessQuery
): Promise<boolean> {

  if (
    authority.issuedState !== "STARTED" ||
    !authority.sessionId ||
    !authority.subjectId ||
    !authority.onboardingId
  ) {
    return false;
  }

  let execute = query;

  if (!execute) {
    const url = process.env.DATABASE_URL;

    if (!url) {
      throw new Error(
        "IPR_V4_INTAKE_DEPENDENCY_UNAVAILABLE"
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
    READINESS_SQL,
    [
      authority.sessionId,
      authority.onboardingId,
      authority.subjectId
    ]
  );

  return (
    rows.length === 1 &&
    rows[0]?.intake_available === true
  );
}
