import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createLocalPrivateCustody
} from "../lib/server/ipr-private-custody-composition";

import {
  sealIdentityDeclaration
} from "../lib/server/ipr-identity-private-envelope";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL,
  ATOMIC_LOCK_KEY_SQL,
  ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
} from "../lib/server/ipr-private-custody-atomic-sql";

import type {
  OnboardingSessionDatabaseExecutor
} from "../lib/server/neon-onboarding-session-repository";

const clock = () =>
  new Date("2026-12-03T12:00:00.000Z");

function harness() {
  const binding = {
    keyId: "composition-key",
    subjectId: "composition-subject",
    onboardingId: "composition-onboarding",
    sessionId: "composition-session",
    recordId: "composition-record",
    requestId: "composition-request"
  };

  const key = randomBytes(32);

  const declaration = JSON.stringify({
    first_name: "Mario",
    last_name: "Esempio",
    date_of_birth: "1990-01-01",
    nationality: "IT",
    residence_country: "IT",
    document_type: "CIE",
    document_issuer_country: "IT"
  });

  const envelope = sealIdentityDeclaration(
    declaration,
    binding,
    key,
    "2026-12-03"
  );

  const material = Buffer.from(key);
  key.fill(0);

  const input = {
    authority: {
      sessionId: binding.sessionId,
      onboardingId: binding.onboardingId,
      subjectId: binding.subjectId,
      issuedState: "CONTACT_VERIFIED" as const
    },
    recordId: binding.recordId,
    requestId: binding.requestId,
    keyId: binding.keyId,
    envelope
  };

  const descriptor = {
    key_id: binding.keyId,
    subject_id: binding.subjectId,
    onboarding_id: binding.onboardingId,
    profile: "HBCE-IPR-CUSTODY-KEY-1.0",
    algorithm: "AES-256-GCM",
    purpose: "IPR_PRIVATE_IDENTITY_CUSTODY",
    environment: "LOCAL_TEST",
    key_state: "ACTIVE",
    valid_from: "2026-12-01T00:00:00.000Z",
    valid_until: "2026-12-31T00:00:00.000Z"
  };

  const query =
    vi.fn<OnboardingSessionDatabaseExecutor["query"]>();

  query.mockResolvedValue([descriptor]);

  const transaction =
    vi.fn<OnboardingSessionDatabaseExecutor["transaction"]>();

  const locks = [
    [{
      onboarding_id: binding.onboardingId,
      subject_id: binding.subjectId
    }],
    [{
      session_id: binding.sessionId
    }],
    [{
      key_id: binding.keyId,
      onboarding_id: binding.onboardingId,
      subject_id: binding.subjectId
    }]
  ];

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

  transaction.mockResolvedValue([
    ...locks,
    [row]
  ]);

  const loadKey = vi.fn(
    async (): Promise<Buffer | null> => material
  );

  const executor = { query, transaction };
  const materialSource = { loadKey };

  const repository = createLocalPrivateCustody({
    executor,
    materialSource,
    clock
  });

  return {
    binding,
    descriptor,
    material,
    input,
    query,
    transaction,
    loadKey,
    executor,
    materialSource,
    repository,
    locks,
    row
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

describe("HBCE persistent custody composition", () => {
  it("performs no I/O during composition", () => {
    const h = harness();

    expect(h.query).not.toHaveBeenCalled();
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it("uses the actual registry provider and repository",
    async () => {
      const h = harness();

      expect(await h.repository.store(h.input))
        .toEqual(expected("STORED"));

      expect(h.query).toHaveBeenCalledTimes(2);
      expect(h.loadKey).toHaveBeenCalledTimes(1);

      for (const call of h.query.mock.calls) {
        expect(call[0])
          .toContain("hbce_ipr_private_custody_keys");

        expect(call[0])
          .toContain("hbce_ipr_private_custody_key_events");

        expect(call[1]).toEqual([h.binding.keyId]);
      }

      expect(h.transaction).toHaveBeenCalledTimes(1);

      const call = h.transaction.mock.calls[0]!;

      expect(call[0].map(statement => statement.query))
        .toEqual([
          ATOMIC_LOCK_ONBOARDING_SQL,
          ATOMIC_LOCK_SESSION_SQL,
          ATOMIC_LOCK_KEY_SQL,
          ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
        ]);

      expect(call[0][2]?.parameters).toEqual([
        h.binding.keyId,
        h.binding.onboardingId,
        h.binding.subjectId
      ]);

      expect(h.material).toEqual(Buffer.alloc(32));

      expect(JSON.stringify(call))
        .not.toContain("Mario");

      expect(JSON.stringify(call))
        .not.toContain("first_name");
    }
  );

  it.each([
    "REVOKED",
    "SUSPENDED",
    "RETIRED"
  ])("denies inactive persistent key %s",
    async (key_state) => {
      const h = harness();

      h.query.mockResolvedValue([{
        ...h.descriptor,
        key_state
      }]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    { key_id: "foreign-key" },
    { subject_id: "foreign-subject" },
    { onboarding_id: "foreign-onboarding" },
    { environment: "PRODUCTION" },
    { valid_until: "2026-12-03T12:00:00.000Z" }
  ])("denies invalid persistent binding",
    async (patch) => {
      const h = harness();

      h.query.mockResolvedValue([{
        ...h.descriptor,
        ...patch
      }]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies a missing persistent descriptor",
    async () => {
      const h = harness();
      h.query.mockResolvedValue([]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies an ambiguous persistent descriptor",
    async () => {
      const h = harness();

      h.query.mockResolvedValue([
        h.descriptor,
        h.descriptor
      ]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies registry failure without fallback",
    async () => {
      const h = harness();

      h.query.mockRejectedValue(
        new Error("SYNTHETIC_REGISTRY_FAILURE")
      );

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.loadKey).not.toHaveBeenCalled();
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies revocation during material retrieval",
    async () => {
      const h = harness();

      h.query
        .mockResolvedValueOnce([h.descriptor])
        .mockResolvedValueOnce([{
          ...h.descriptor,
          key_state: "REVOKED"
        }]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.material).toEqual(Buffer.alloc(32));
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies unavailable material without fallback",
    async () => {
      const h = harness();
      h.loadKey.mockResolvedValue(null);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("preserves final database authority denial",
    async () => {
      const h = harness();

      h.transaction.mockResolvedValue([
        ...h.locks,
        []
      ]);

      expect(await h.repository.store(h.input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

  it("preserves uncertain commit without retry",
    async () => {
      const h = harness();

      h.transaction.mockRejectedValue(
        new Error("SYNTHETIC_COMMIT_ACK_LOST")
      );

      expect(await h.repository.store(h.input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
      expect(h.query).toHaveBeenCalledTimes(2);
    }
  );

  it("requires explicit key material dependency", () => {
    const h = harness();

    expect(() => createLocalPrivateCustody({
      executor: h.executor,
      materialSource: null as never,
      clock
    })).toThrow("PRIVATE_CUSTODY_DEPENDENCY_REQUIRED");
  });

  it("requires explicit database dependency", () => {
    const h = harness();

    expect(() => createLocalPrivateCustody({
      executor: null as never,
      materialSource: h.materialSource,
      clock
    })).toThrow("PRIVATE_CUSTODY_DEPENDENCY_REQUIRED");
  });
});
