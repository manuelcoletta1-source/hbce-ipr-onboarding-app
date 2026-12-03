import "server-only";

import {
  PRIVATE_CUSTODY_KEY_PROFILE,
  type CustodyKeyDescriptor,
  type CustodyKeyRegistry,
  type CustodyKeyState
} from "@/lib/server/ipr-private-custody-key-provider";

import type {
  OnboardingSessionDatabaseExecutor
} from "@/lib/server/neon-onboarding-session-repository";

const READ_DESCRIPTOR_SQL = `
SELECT
  k.key_id,
  k.subject_id,
  k.onboarding_id,
  k.profile,
  k.algorithm,
  k.purpose,
  k.environment,
  k.key_state,
  to_char(
    k.valid_from AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  ) AS valid_from,
  to_char(
    k.valid_until AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  ) AS valid_until
FROM hbce_ipr_private_custody_keys k
JOIN hbce_ipr_private_custody_key_events e
  ON e.key_id = k.key_id
 AND e.subject_id = k.subject_id
 AND e.onboarding_id = k.onboarding_id
 AND e.revision = k.revision
 AND e.resulting_state = k.key_state
WHERE k.key_id = $1
  AND k.environment = 'LOCAL_TEST'
  AND k.valid_from =
    date_trunc('milliseconds', k.valid_from)
  AND k.valid_until =
    date_trunc('milliseconds', k.valid_until)
LIMIT 2
`;

function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 160 &&
    !/[^A-Za-z0-9._:-]/.test(value)
  );
}

function validTime(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const parsed = Date.parse(value);

  return (
    Number.isFinite(parsed) &&
    new Date(parsed).toISOString() === value
  );
}

function validState(
  value: unknown
): value is CustodyKeyState {
  return (
    value === "ACTIVE" ||
    value === "SUSPENDED" ||
    value === "REVOKED" ||
    value === "RETIRED"
  );
}

export class NeonIprPrivateCustodyKeyRegistry
implements CustodyKeyRegistry {
  constructor(
    private readonly executor: Pick<
      OnboardingSessionDatabaseExecutor,
      "query"
    >
  ) {}

  async getDescriptor(
    keyId: string
  ): Promise<CustodyKeyDescriptor | null> {
    if (!validId(keyId)) {
      return null;
    }

    try {
      const rows = await this.executor.query(
        READ_DESCRIPTOR_SQL,
        [keyId]
      );

      if (rows.length !== 1) {
        return null;
      }

      const row = rows[0];

      if (
        !row ||
        row.key_id !== keyId ||
        !validId(row.subject_id) ||
        !validId(row.onboarding_id) ||
        row.profile !== PRIVATE_CUSTODY_KEY_PROFILE ||
        row.algorithm !== "AES-256-GCM" ||
        row.purpose !== "IPR_PRIVATE_IDENTITY_CUSTODY" ||
        row.environment !== "LOCAL_TEST" ||
        !validState(row.key_state) ||
        !validTime(row.valid_from) ||
        !validTime(row.valid_until) ||
        Date.parse(row.valid_from) >=
          Date.parse(row.valid_until)
      ) {
        return null;
      }

      return Object.freeze({
        profile: PRIVATE_CUSTODY_KEY_PROFILE,
        algorithm: "AES-256-GCM",
        purpose: "IPR_PRIVATE_IDENTITY_CUSTODY",
        environment: "LOCAL_TEST",
        keyId,
        subjectId: row.subject_id,
        onboardingId: row.onboarding_id,
        state: row.key_state,
        validFrom: row.valid_from,
        validUntil: row.valid_until
      });

    } catch {
      return null;
    }
  }
}
