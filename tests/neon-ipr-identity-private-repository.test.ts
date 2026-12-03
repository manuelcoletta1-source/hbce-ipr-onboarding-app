import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  randomBytes,
  createHash
} from "node:crypto";

vi.mock("server-only", () => ({}));

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL,
  ATOMIC_LOCK_KEY_SQL,
  ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
} from "../lib/server/ipr-private-custody-atomic-sql";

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

const syntheticKey = randomBytes(32);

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
      syntheticKey,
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

function keyLock(input: PrivateIdentityCustodyInput) {
  return [{
    key_id: input.keyId,
    onboarding_id: input.authority.onboardingId,
    subject_id: input.authority.subjectId
  }];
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

  const resolveForCustody = vi.fn(
    async (): Promise<Buffer | null> =>
      Buffer.from(syntheticKey)
  );

  return {
    query,
    transaction,
    resolveForCustody,
    repository:
      new NeonIprIdentityPrivateRepository(
        executor,
        { resolveForCustody },
        () => new Date("2026-12-02T12:00:00Z")
      )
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

  it("denies unavailable custody keys", async () => {
    const h = harness();
    h.resolveForCustody.mockResolvedValue(null);

    expect(await h.repository.store(buildInput()))
      .toEqual(expected("DENIED_OR_CONFLICT"));

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("denies key provider failure", async () => {
    const h = harness();

    h.resolveForCustody.mockRejectedValue(
      new Error("SYNTHETIC_KEY_UNAVAILABLE")
    );

    expect(await h.repository.store(buildInput()))
      .toEqual(expected("DENIED_OR_CONFLICT"));

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it.each([0, 16, 31, 33, 64])(
    "denies invalid key length %s",
    async (length) => {
      const h = harness();

      h.resolveForCustody.mockResolvedValue(
        Buffer.alloc(length)
      );

      expect(await h.repository.store(buildInput()))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies a different cryptographic key", async () => {
    const h = harness();

    h.resolveForCustody.mockResolvedValue(
      randomBytes(32)
    );

    expect(await h.repository.store(buildInput()))
      .toEqual(expected("DENIED_OR_CONFLICT"));

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it.each([
    "subjectId",
    "onboardingId",
    "sessionId"
  ] as const)(
    "denies foreign authority binding %s",
    async (field) => {
      const input = buildInput();
      const h = harness();

      expect(await h.repository.store({
        ...input,
        authority: {
          ...input.authority,
          [field]: "foreign-authority"
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    "recordId",
    "requestId",
    "keyId"
  ] as const)(
    "denies foreign custody binding %s",
    async (field) => {
      const input = buildInput();
      const h = harness();

      expect(await h.repository.store({
        ...input,
        [field]: "foreign-binding"
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it.each(["nonce", "tag"] as const)(
    "denies authentic-length tampering of %s",
    async (field) => {
      const input = buildInput();
      const h = harness();

      const bytes = Buffer.from(
        input.envelope[field], "base64url"
      );

      bytes[0] = bytes[0]! ^ 1;

      expect(await h.repository.store({
        ...input,
        envelope: {
          ...input.envelope,
          [field]: bytes.toString("base64url")
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("denies ciphertext tampering with recomputed hash",
    async () => {
      const input = buildInput();
      const h = harness();

      const bytes = Buffer.from(
        input.envelope.ciphertext, "base64url"
      );

      bytes[0] = bytes[0]! ^ 1;

      expect(await h.repository.store({
        ...input,
        envelope: {
          ...input.envelope,
          ciphertext: bytes.toString("base64url"),
          ciphertextSha256: createHash("sha256")
            .update(bytes)
            .digest("hex")
        }
      })).toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("clears caller-owned key material after authentication",
    async () => {
      const input = buildInput();
      const h = harness();
      const ownedKey = Buffer.from(syntheticKey);

      h.resolveForCustody.mockResolvedValue(ownedKey);

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        keyLock(input),
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("STORED"));

      expect(ownedKey.equals(Buffer.alloc(32)))
        .toBe(true);
    }
  );

  it("clears caller-owned key material after rejection",
    async () => {
      const h = harness();
      const ownedKey = randomBytes(32);

      h.resolveForCustody.mockResolvedValue(ownedKey);

      expect(await h.repository.store(buildInput()))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(ownedKey.equals(Buffer.alloc(32)))
        .toBe(true);

      expect(h.transaction).not.toHaveBeenCalled();
    }
  );

  it("preserves authenticated input across async key resolution",
    async () => {
      const original = buildInput();

      const mutable = {
        ...original,
        authority: { ...original.authority },
        envelope: { ...original.envelope }
      };

      const h = harness();

      let releaseKey!: (key: Buffer) => void;

      h.resolveForCustody.mockImplementationOnce(
        () => new Promise<Buffer>((resolve) => {
          releaseKey = resolve;
        })
      );

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: original.authority.onboardingId,
          subject_id: original.authority.subjectId
        }],
        [{ session_id: original.authority.sessionId }],
        keyLock(original),
        [buildRow(original)]
      ]);

      const pending = h.repository.store(mutable);

      mutable.recordId = "changed-record";
      mutable.requestId = "changed-request";
      mutable.authority.sessionId = "changed-session";
      mutable.envelope.tag = "changed-tag";

      releaseKey(Buffer.from(syntheticKey));

      expect(await pending)
        .toEqual(expected("STORED"));

      expect(h.transaction.mock.calls[0]?.[0][3]?.parameters)
        .toEqual([
          original.authority.sessionId,
          original.authority.onboardingId,
          original.authority.subjectId,
          original.recordId,
          original.requestId,
          original.keyId,
          original.envelope.nonce,
          original.envelope.ciphertext,
          original.envelope.tag,
          original.envelope.ciphertextSha256
        ]);
    }
  );

  it("stores only through a four-statement atomic transaction",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        keyLock(input),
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

      expect(call[0]).toHaveLength(4);

      expect(call[0].map(statement => statement.query))
        .toEqual([
          ATOMIC_LOCK_ONBOARDING_SQL,
          ATOMIC_LOCK_SESSION_SQL,
          ATOMIC_LOCK_KEY_SQL,
          ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
        ]);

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

      expect(call[0][2]?.query)
        .toContain("hbce_ipr_private_custody_keys");

      expect(call[0][2]?.query)
        .toContain("FOR UPDATE");

      expect(call[0][2]?.parameters).toEqual([
        input.keyId,
        input.authority.onboardingId,
        input.authority.subjectId
      ]);

      expect(call[0][3]?.parameters).toEqual([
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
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
        keyLock(input),
        []
      ]);

      await h.repository.store(input);

      const sql =
        h.transaction.mock.calls[0]?.[0][3]?.query;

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
        "k.key_state = 'ACTIVE'",
        "hbce_ipr_private_custody_key_events",
        "e.revision = k.revision",
        "e.resulting_state = k.key_state",
        "k.valid_until > statement_timestamp()",
        "ON CONFLICT DO NOTHING"
      ]) {
        expect(sql).toContain(predicate);
      }
    }
  );

  it.each([
    {
      label: "missing key lock",
      keyRows: []
    },
    {
      label: "foreign key",
      keyRows: [{
        key_id: "foreign-key",
        onboarding_id: "onboarding-synthetic-001",
        subject_id: "subject-synthetic-001"
      }]
    },
    {
      label: "foreign onboarding",
      keyRows: [{
        key_id: "test-key-v1",
        onboarding_id: "foreign-onboarding",
        subject_id: "subject-synthetic-001"
      }]
    },
    {
      label: "foreign subject",
      keyRows: [{
        key_id: "test-key-v1",
        onboarding_id: "onboarding-synthetic-001",
        subject_id: "foreign-subject"
      }]
    }
  ])("rejects inconsistent key lock: $label",
    async ({ keyRows }) => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        keyRows,
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
      expect(h.query).not.toHaveBeenCalled();
    }
  );

  it("denies persistence when final key authority fails",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        keyLock(input),
        []
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("DENIED_OR_CONFLICT"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

  it("rejects multiple key lock acknowledgements",
    async () => {
      const input = buildInput();
      const h = harness();

      h.transaction.mockResolvedValue([
        [{
          onboarding_id: input.authority.onboardingId,
          subject_id: input.authority.subjectId
        }],
        [{ session_id: input.authority.sessionId }],
        [...keyLock(input), ...keyLock(input)],
        [buildRow(input)]
      ]);

      expect(await h.repository.store(input))
        .toEqual(expected("OUTCOME_UNKNOWN"));

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

});
