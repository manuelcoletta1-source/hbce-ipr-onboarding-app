import { randomBytes, createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  LocalPrivateCustodyKeyProvider,
  PRIVATE_CUSTODY_KEY_PROFILE,
  type CustodyKeyDescriptor
} from "../lib/server/ipr-private-custody-key-provider";

import {
  NeonIprIdentityPrivateRepository,
  type PrivateIdentityCustodyInput
} from "../lib/server/neon-ipr-identity-private-repository";

import {
  sealIdentityDeclaration
} from "../lib/server/ipr-identity-private-envelope";

import type {
  OnboardingSessionDatabaseExecutor
} from "../lib/server/neon-onboarding-session-repository";

const clock = () =>
  new Date("2026-12-03T12:00:00.000Z");

const declaration = JSON.stringify({
  first_name: "Mario",
  last_name: "Esempio",
  date_of_birth: "1990-01-01",
  nationality: "IT",
  residence_country: "IT",
  document_type: "CIE",
  document_issuer_country: "IT"
});

function harness() {
  const key = randomBytes(32);

  const authority = {
    subjectId: "subject-integration-001",
    onboardingId: "onboarding-integration-001",
    sessionId: "session-integration-001",
    issuedState: "CONTACT_VERIFIED" as const
  };

  const binding = {
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    sessionId: authority.sessionId,
    recordId: "record-integration-001",
    requestId: "request-integration-001",
    keyId: "integration-key-v1"
  };

  const descriptor: CustodyKeyDescriptor = {
    profile: PRIVATE_CUSTODY_KEY_PROFILE,
    algorithm: "AES-256-GCM",
    purpose: "IPR_PRIVATE_IDENTITY_CUSTODY",
    environment: "LOCAL_TEST",
    keyId: binding.keyId,
    subjectId: binding.subjectId,
    onboardingId: binding.onboardingId,
    state: "ACTIVE",
    validFrom: "2026-12-01T00:00:00.000Z",
    validUntil: "2026-12-31T00:00:00.000Z"
  };

  const envelope = sealIdentityDeclaration(
    declaration,
    binding,
    key,
    "2026-12-03"
  );

  const input: PrivateIdentityCustodyInput = {
    authority,
    recordId: binding.recordId,
    requestId: binding.requestId,
    keyId: binding.keyId,
    envelope
  };

  const material = Buffer.from(key);
  key.fill(0);

  const getDescriptor = vi.fn(
    async (): Promise<CustodyKeyDescriptor | null> =>
      descriptor
  );

  const loadKey = vi.fn(
    async (): Promise<Buffer | null> =>
      material
  );

  const provider = new LocalPrivateCustodyKeyProvider(
    { getDescriptor },
    { loadKey },
    clock
  );

  const resolve = vi.spyOn(
    provider,
    "resolveForCustody"
  );

  const query =
    vi.fn<OnboardingSessionDatabaseExecutor["query"]>();

  const transaction =
    vi.fn<OnboardingSessionDatabaseExecutor["transaction"]>();

  const row = {
    record_id: binding.recordId,
    request_id: binding.requestId,
    key_id: binding.keyId,
    subject_id: binding.subjectId,
    onboarding_id: binding.onboardingId,
    session_id: binding.sessionId,
    ciphertext_sha256: envelope.ciphertextSha256,
    identity_verified: false,
    source_proof_verified: false,
    ipr_issuance_authorized: false,
    runtime_authorized: false
  };

  const locks = [
    [{
      onboarding_id: binding.onboardingId,
      subject_id: binding.subjectId
    }],
    [{ session_id: binding.sessionId }],
    [{
      key_id: binding.keyId,
      onboarding_id: binding.onboardingId,
      subject_id: binding.subjectId
    }]
  ];

  transaction.mockResolvedValue([
    ...locks,
    [row]
  ]);

  const repository =
    new NeonIprIdentityPrivateRepository(
      { query, transaction },
      provider,
      clock
    );

  return {
    input,
    binding,
    descriptor,
    material,
    getDescriptor,
    loadKey,
    resolve,
    query,
    transaction,
    repository,
    row,
    locks
  };
}

function expected(
  status: "STORED" |
    "DENIED_OR_CONFLICT" |
    "OUTCOME_UNKNOWN"
) {
  return {
    status,
    persistenceConfirmed: status === "STORED",
    identityVerified: false,
    sourceProofVerified: false,
    iprIssuanceAuthorized: false,
    runtimeAuthorized: false
  };
}

describe("HBCE integrated private custody", () => {
  it("authenticates through the actual provider and repository",
    async () => {
      const h = harness();

      expect(await h.repository.store(h.input))
        .toEqual(expected("STORED"));

      expect(h.resolve)
        .toHaveBeenCalledWith(h.binding);

      expect(h.getDescriptor)
        .toHaveBeenCalledTimes(2);

      expect(h.loadKey)
        .toHaveBeenCalledTimes(1);

      expect(h.transaction)
        .toHaveBeenCalledTimes(1);

      expect(h.query).not.toHaveBeenCalled();

      const call = h.transaction.mock.calls[0]!;

      expect(call[0]).toHaveLength(4);

      expect(call[0][2]?.query)
        .toContain("hbce_ipr_private_custody_keys");

      expect(call[0][2]?.query)
        .toContain("FOR UPDATE");

      expect(call[0][2]?.parameters).toEqual([
        h.binding.keyId,
        h.binding.onboardingId,
        h.binding.subjectId
      ]);

      expect(call[0][3]?.parameters).toEqual([
        h.binding.sessionId,
        h.binding.onboardingId,
        h.binding.subjectId,
        h.binding.recordId,
        h.binding.requestId,
        h.binding.keyId,
        h.input.envelope.nonce,
        h.input.envelope.ciphertext,
        h.input.envelope.tag,
        h.input.envelope.ciphertextSha256
      ]);

      expect(h.material)
        .toEqual(Buffer.alloc(32));

      const resolved = await h.resolve.mock.results[0]!.value;

      expect(resolved)
        .toEqual(Buffer.alloc(32));

      expect(JSON.stringify(call))
        .not.toContain("Mario");

      expect(JSON.stringify(call))
        .not.toContain("1990-01-01");

      expect(JSON.stringify(call))
        .not.toContain("first_name");
    }
  );

  it.each([
    "REVOKED",
    "SUSPENDED",
    "RETIRED"
  ] as const)(
    "denies inactive key state %s before persistence",
    async (state) => {
      const h = harness();

      h.getDescriptor.mockResolvedValue({
        ...h.descriptor,
        state
      });

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    { subjectId: "foreign-subject" },
    { onboardingId: "foreign-onboarding" },
    { keyId: "foreign-key" },
    { validUntil: "2026-12-03T12:00:00.000Z" }
  ])(
    "denies foreign or expired key descriptors",
    async (patch) => {
      const h = harness();

      h.getDescriptor.mockResolvedValue({
        ...h.descriptor,
        ...patch
      });

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies revocation during material retrieval",
    async () => {
      const h = harness();

      h.getDescriptor
        .mockResolvedValueOnce(h.descriptor)
        .mockResolvedValueOnce({
          ...h.descriptor,
          state: "REVOKED"
        });

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.material)
        .toEqual(Buffer.alloc(32));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies missing registry descriptor",
    async () => {
      const h = harness();

      h.getDescriptor.mockResolvedValue(null);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies unavailable key material",
    async () => {
      const h = harness();

      h.loadKey.mockResolvedValue(null);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies a different key from an eligible registry",
    async () => {
      const h = harness();

      const foreign = randomBytes(32);

      h.loadKey.mockResolvedValue(foreign);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(foreign)
        .toEqual(Buffer.alloc(32));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    "sessionId",
    "requestId",
    "recordId"
  ] as const)(
    "denies foreign authenticated binding %s",
    async (field) => {
      const h = harness();

      const altered = {
        ...h.input,
        authority: {
          ...h.input.authority
        }
      };

      if (field === "sessionId") {
        altered.authority.sessionId =
          "foreign-session";
      } else {
        altered[field] = "foreign-binding";
      }

      expect(await h.repository.store(altered))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies modified ciphertext with recomputed digest",
    async () => {
      const h = harness();

      const bytes = Buffer.from(
        h.input.envelope.ciphertext,
        "base64url"
      );

      bytes[0] = bytes[0]! ^ 1;

      expect(await h.repository.store({
        ...h.input,
        envelope: {
          ...h.input.envelope,
          ciphertext: bytes.toString("base64url"),
          ciphertextSha256: createHash("sha256")
            .update(bytes)
            .digest("hex")
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies a session without verified contacts",
    async () => {
      const h = harness();

      expect(await h.repository.store({
        ...h.input,
        authority: {
          ...h.input.authority,
          issuedState: "STARTED"
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.resolve).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("preserves database authority denial after GCM success",
    async () => {
      const h = harness();

      h.transaction.mockResolvedValue([
        ...h.locks,
        []
      ]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.getDescriptor)
        .toHaveBeenCalledTimes(2);

      expect(h.transaction)
        .toHaveBeenCalledTimes(1);
    }
  );

  it("does not grant authority from a forged acknowledgement",
    async () => {
      const h = harness();

      h.transaction.mockResolvedValue([
        ...h.locks,
        [{
          ...h.row,
          ipr_issuance_authorized: true
        }]
      ]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("OUTCOME_UNKNOWN"));
    }
  );

  it("preserves uncertainty without retry after lost acknowledgement",
    async () => {
      const h = harness();

      h.transaction.mockRejectedValue(
        new Error("SYNTHETIC_COMMIT_ACK_LOST")
      );

      expect(await h.repository.store(h.input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction)
        .toHaveBeenCalledTimes(1);

      expect(h.query).not.toHaveBeenCalled();
    }
  );
});
