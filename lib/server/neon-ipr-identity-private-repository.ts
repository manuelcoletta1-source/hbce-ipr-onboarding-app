import "server-only";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL,
  ATOMIC_LOCK_KEY_SQL,
  ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
} from "@/lib/server/ipr-private-custody-atomic-sql";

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
            query: ATOMIC_LOCK_ONBOARDING_SQL,
            parameters: [
              a.onboardingId,
              a.subjectId
            ]
          },
          {
            query: ATOMIC_LOCK_SESSION_SQL,
            parameters: binding
          },
          {
            query: ATOMIC_LOCK_KEY_SQL,
            parameters: [
              input.keyId,
              a.onboardingId,
              a.subjectId
            ]
          },
          {
            query: ATOMIC_INSERT_PRIVATE_DECLARATION_SQL,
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
        rows.length === 4 &&
        rows[3]?.length === 0
      ) {
        return result("DENIED_OR_CONFLICT");
      }

      const row = rows[3]?.[0];

      if (
        rows.length !== 4 ||
        rows[0]?.length !== 1 ||
        rows[0]?.[0]?.onboarding_id !==
          a.onboardingId ||
        rows[0]?.[0]?.subject_id !==
          a.subjectId ||
        rows[1]?.length !== 1 ||
        rows[1]?.[0]?.session_id !==
          a.sessionId ||
        rows[2]?.length !== 1 ||
        rows[2]?.[0]?.key_id !==
          input.keyId ||
        rows[2]?.[0]?.onboarding_id !==
          a.onboardingId ||
        rows[2]?.[0]?.subject_id !==
          a.subjectId ||
        rows[3]?.length !== 1 ||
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
