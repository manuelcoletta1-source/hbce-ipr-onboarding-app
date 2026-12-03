import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  randomBytes
} from "node:crypto";

vi.mock("server-only", () => ({}));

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

const fixture = {
  first_name: "Mario",
  last_name: "Esempio",
  date_of_birth: "1990-01-01",
  nationality: "IT",
  residence_country: "IT",
  document_type: "CIE",
  document_issuer_country: "IT"
};

function buildInput(): PrivateIdentityCustodyInput {
  const authority = {
    sessionId: "session-synthetic-001",
    onboardingId: "onboarding-synthetic-001",
    subjectId: "subject-synthetic-001",
    issuedState: "CONTACT_VERIFIED" as const
  };

  const recordId = "record-synthetic-001";
  const requestId = "request-synthetic-001";
  const keyId = "test-key-v1";

  return {
    authority,
    recordId,
    requestId,
    keyId,
    envelope: sealIdentityDeclaration(
      JSON.stringify(fixture),
      {
        subjectId: authority.subjectId,
        onboardingId: authority.onboardingId,
        sessionId: authority.sessionId,
        requestId,
        recordId,
        keyId
      },
      randomBytes(32),
      "2026-12-02"
    )
  };
}

function buildRow(input: PrivateIdentityCustodyInput) {
  return {
    record_id: input.recordId,
    request_id: input.requestId,
    key_id: input.keyId,
    subject_id: input.authority.subjectId,
    onboarding_id: input.authority.onboardingId,
    session_id: input.authority.sessionId,
    ciphertext_sha256:
      input.envelope.ciphertextSha256,
    identity_verified: false,
    source_proof_verified: false,
    ipr_issuance_authorized: false,
    runtime_authorized: false
  };
}

function harness() {
  const query =
    vi.fn<OnboardingSessionDatabaseExecutor["query"]>();

  const transaction =
    vi.fn<OnboardingSessionDatabaseExecutor["transaction"]>();

  const executor = {
    query,
    transaction
  } satisfies OnboardingSessionDatabaseExecutor;

  return {
    query,
    transaction,
    repository:
      new NeonIprIdentityPrivateRepository(executor)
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

describe("IPR private custody repository", () => {
  it("stores only through a three-statement transaction",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("STORED"));

      expect(h.query).not.toHaveBeenCalled();
      expect(h.transaction).toHaveBeenCalledTimes(1);

      const call = h.transaction.mock.calls[0]!;

      expect(call[1]).toEqual({
        isolationLevel: "ReadCommitted",
        readOnly: false
      });

      expect(call[0]).toHaveLength(3);

      expect(call[0][0]?.query)
        .toContain("FOR UPDATE");

      expect(call[0][0]?.parameters).toEqual([
        input.authority.onboardingId,
        input.authority.subjectId
      ]);

      expect(call[0][1]?.query)
        .toContain("FOR UPDATE");

      expect(call[0][1]?.parameters).toEqual([
        input.authority.sessionId,
        input.authority.onboardingId,
        input.authority.subjectId
      ]);

      expect(call[0][2]?.parameters).toEqual([
        input.authority.sessionId,
        input.authority.onboardingId,
        input.authority.subjectId,
        input.recordId,
        input.requestId,
        input.keyId,
        input.envelope.nonce,
        input.envelope.ciphertext,
        input.envelope.tag,
        input.envelope.ciphertextSha256
      ]);

      expect(JSON.stringify(call))
        .not.toContain("Mario");

      expect(JSON.stringify(call))
        .not.toContain("1990-01-01");
    }
  );

  it("requires CONTACT_VERIFIED before database access",
    async () => {
      const input = buildInput();
      const h = harness();

      const result = await h.repository.store({
        ...input,
        authority: {
          ...input.authority,
          issuedState: "STARTED"
        }
      });

      expect(result)
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    "",
    "bad\nidentifier",
    "bad identifier",
    "x".repeat(161)
  ])("rejects malformed record identifiers",
    async (recordId) => {
      const h = harness();

      expect(await h.repository.store({
        ...buildInput(),
        recordId
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    { nonce: "invalid" },
    { tag: "invalid" },
    { ciphertext: "" },
    { ciphertext: "AB" },
    { ciphertextSha256: "0".repeat(64) }
  ])("rejects malformed encrypted envelopes",
    async (override) => {
      const input = buildInput();
      const h = harness();

      expect(await h.repository.store({
        ...input,
        envelope: {
          ...input.envelope,
          ...override
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies an insert returning no record",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        []
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("DENIED_OR_CONFLICT"));
    }
  );

  it.each([
    { record_id: "foreign-record" },
    { request_id: "foreign-request" },
    { key_id: "foreign-key" },
    { subject_id: "foreign-subject" },
    { onboarding_id: "foreign-onboarding" },
    { session_id: "foreign-session" },
    { ciphertext_sha256: "0".repeat(64) },
    { identity_verified: true },
    { source_proof_verified: true },
    { ipr_issuance_authorized: true },
    { runtime_authorized: true },
    { identity_verified: null },
    { identity_verified: "false" }
  ])("rejects inconsistent database acknowledgements",
    async (override) => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        [{ ...buildRow(input), ...override }]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

  it("does not confirm persistence without a session lock",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));
    }
  );


  it("does not confirm persistence without an onboarding lock",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [],
        [{ session_id: input.authority.sessionId }],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

  it("rejects a foreign onboarding lock acknowledgement",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: "foreign-onboarding",
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));
    }
  );

  it("rejects a foreign subject lock acknowledgement",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: "foreign-subject"
        }],
        [{ session_id: input.authority.sessionId }],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));
    }
  );

  it("rejects multiple returned records",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        [buildRow(input), buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));
    }
  );

  it("does not retry after an uncertain transaction",
    async () => {
      const h = harness();

      h.transaction.mockRejectedValue(
        new Error("SYNTHETIC_COMMIT_ACK_LOST")
      );

      expect(await h.repository.store(buildInput()))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
      expect(h.query).not.toHaveBeenCalled();
    }
  );

  it("contains the required SQL authority predicates",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        []
      ]);

      await h.repository.store(input);

      const sql =
        h.transaction.mock.calls[0]?.[0][2]?.query;

      expect(sql).toBeDefined();

      for (const predicate of [
        "statement_timestamp()",
        "CONTACT_VERIFIED",
        "revocation_state = 'clear'",
        "absolute_expires_at > t.now_at",
        "SESSION_CREATED",
        "SESSION_ROTATED",
        "SESSION_REVOKED",
        "SESSION_EXPIRED",
        "SESSION_ACTIVITY",
        "1800 seconds",
        "ON CONFLICT DO NOTHING"
      ]) {
        expect(sql).toContain(predicate);
      }
    }
  );
});
