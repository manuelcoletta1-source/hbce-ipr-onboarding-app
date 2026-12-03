import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  OnboardingSessionDatabaseExecutor
} from "@/lib/server/neon-onboarding-session-repository";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

import {
  IDENTITY_ENVELOPE_VERSION,
  openIdentityDeclaration,
  type IdentityPrivateEnvelope
} from "@/lib/server/ipr-identity-private-envelope";

// Candidate server-side key resolution contract.
// Implementations must enforce key scope and lifecycle.
// Returned key material must be a caller-owned copy.
export interface PrivateIdentityCustodyKeyProvider {
  resolveForCustody(
    binding: Readonly<{
      subjectId: string;
      onboardingId: string;
      sessionId: string;
      requestId: string;
      recordId: string;
      keyId: string;
    }>
  ): Promise<Buffer | null>;
}

export type PrivateIdentityCustodyInput = {
  readonly authority: OnboardingSessionAuthority;
  readonly recordId: string;
  readonly requestId: string;
  readonly keyId: string;
  readonly envelope: IdentityPrivateEnvelope;
};

export type PrivateIdentityCustodyResult = {
  readonly status:
    | "STORED"
    | "DENIED_OR_CONFLICT"
    | "OUTCOME_UNKNOWN";
  readonly persistenceConfirmed: boolean;
  readonly identityVerified: false;
  readonly sourceProofVerified: false;
  readonly iprIssuanceAuthorized: false;
  readonly runtimeAuthorized: false;
};

const LOCK_ONBOARDING_SQL = `
SELECT onboarding_id, subject_id
FROM hbce_onboardings
WHERE onboarding_id = $1
  AND subject_id = $2
FOR UPDATE
`;

const LOCK_SESSION_SQL = `
SELECT session_id
FROM hbce_onboarding_sessions
WHERE session_id = $1
  AND onboarding_id = $2
  AND subject_id = $3
FOR UPDATE
`;

const INSERT_PRIVATE_DECLARATION_SQL = `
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

function validId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 160 &&
    !/[^A-Za-z0-9._:-]/.test(value)
  );
}

function canonicalBytes(
  value: unknown,
  min: number,
  max: number
): Buffer | null {
  if (
    typeof value !== "string" ||
    value.length > 10923 ||
    /[^A-Za-z0-9_-]/.test(value)
  ) {
    return null;
  }

  const bytes = Buffer.from(value, "base64url");

  if (
    bytes.length < min ||
    bytes.length > max ||
    bytes.toString("base64url") !== value
  ) {
    return null;
  }

  return bytes;
}

function result(
  status: PrivateIdentityCustodyResult["status"]
): PrivateIdentityCustodyResult {
  return {
    status,
    persistenceConfirmed: status === "STORED",
    identityVerified: false,
    sourceProofVerified: false,
    iprIssuanceAuthorized: false,
    runtimeAuthorized: false
  };
}

export class NeonIprIdentityPrivateRepository {
  constructor(
    private readonly executor:
      OnboardingSessionDatabaseExecutor,
    private readonly keyProvider:
      PrivateIdentityCustodyKeyProvider,
    private readonly clock: () => Date =
      () => new Date()
  ) {}

  async store(
    supplied: PrivateIdentityCustodyInput
  ): Promise<PrivateIdentityCustodyResult> {
    let input: PrivateIdentityCustodyInput;

    try {
      input = Object.freeze({
        authority: Object.freeze({
          sessionId: supplied.authority.sessionId,
          onboardingId: supplied.authority.onboardingId,
          subjectId: supplied.authority.subjectId,
          issuedState: supplied.authority.issuedState
        }),
        recordId: supplied.recordId,
        requestId: supplied.requestId,
        keyId: supplied.keyId,
        envelope: Object.freeze({
          version: supplied.envelope.version,
          algorithm: supplied.envelope.algorithm,
          nonce: supplied.envelope.nonce,
          ciphertext: supplied.envelope.ciphertext,
          tag: supplied.envelope.tag,
          ciphertextSha256:
            supplied.envelope.ciphertextSha256
        })
      });
      const a = input.authority;
      const e = input.envelope;

      if (
        a.issuedState !== "CONTACT_VERIFIED" ||
        ![
          a.sessionId,
          a.onboardingId,
          a.subjectId,
          input.recordId,
          input.requestId,
          input.keyId
        ].every(validId) ||
        e.version !== IDENTITY_ENVELOPE_VERSION ||
        e.algorithm !== "AES-256-GCM"
      ) {
        return result("DENIED_OR_CONFLICT");
      }

      const ciphertext = canonicalBytes(
        e.ciphertext, 1, 8192
      );

      if (
        !canonicalBytes(e.nonce, 12, 12) ||
        !canonicalBytes(e.tag, 16, 16) ||
        !ciphertext ||
        createHash("sha256")
          .update(ciphertext)
          .digest("hex") !== e.ciphertextSha256
      ) {
        return result("DENIED_OR_CONFLICT");
      }
    } catch {
      return result("DENIED_OR_CONFLICT");
    }

    // Authenticate before any database transaction.
    const cryptoBinding = Object.freeze({
      subjectId: input.authority.subjectId,
      onboardingId: input.authority.onboardingId,
      sessionId: input.authority.sessionId,
      requestId: input.requestId,
      recordId: input.recordId,
      keyId: input.keyId
    });

    let key: Buffer | null = null;

    try {
      key = await this.keyProvider.resolveForCustody(
        cryptoBinding
      );

      if (!Buffer.isBuffer(key) || key.length !== 32) {
        return result("DENIED_OR_CONFLICT");
      }

      const serverDate =
        this.clock().toISOString().slice(0, 10);

      openIdentityDeclaration(
        input.envelope,
        cryptoBinding,
        key,
        serverDate
      );

    } catch {
      return result("DENIED_OR_CONFLICT");
    } finally {
      if (Buffer.isBuffer(key)) {
        key.fill(0);
      }
    }

    try {
      const a = input.authority;
      const e = input.envelope;

      const binding = [
        a.sessionId,
        a.onboardingId,
        a.subjectId
      ];

      const rows = await this.executor.transaction(
        [
          {
            query: LOCK_ONBOARDING_SQL,
            parameters: [
              a.onboardingId,
              a.subjectId
            ]
          },
          {
            query: LOCK_SESSION_SQL,
            parameters: binding
          },
          {
            query: INSERT_PRIVATE_DECLARATION_SQL,
            parameters: [
              ...binding,
              input.recordId,
              input.requestId,
              input.keyId,
              e.nonce,
              e.ciphertext,
              e.tag,
              e.ciphertextSha256
            ]
          }
        ],
        {
          isolationLevel: "ReadCommitted",
          readOnly: false
        }
      );

      if (
        rows.length === 3 &&
        rows[2]?.length === 0
      ) {
        return result("DENIED_OR_CONFLICT");
      }

      const row = rows[2]?.[0];

      if (
        rows.length !== 3 ||
        rows[0]?.length !== 1 ||
        rows[0]?.[0]?.onboarding_id !==
          a.onboardingId ||
        rows[0]?.[0]?.subject_id !==
          a.subjectId ||
        rows[1]?.length !== 1 ||
        rows[1]?.[0]?.session_id !==
          a.sessionId ||
        rows[2]?.length !== 1 ||
        !row ||
        row.record_id !== input.recordId ||
        row.request_id !== input.requestId ||
        row.key_id !== input.keyId ||
        row.subject_id !== a.subjectId ||
        row.onboarding_id !== a.onboardingId ||
        row.session_id !== a.sessionId ||
        row.ciphertext_sha256 !==
          e.ciphertextSha256 ||
        row.identity_verified !== false ||
        row.source_proof_verified !== false ||
        row.ipr_issuance_authorized !== false ||
        row.runtime_authorized !== false
      ) {
        return result("OUTCOME_UNKNOWN");
      }

      return result("STORED");

    } catch {
      return result("OUTCOME_UNKNOWN");
    }
  }
}
