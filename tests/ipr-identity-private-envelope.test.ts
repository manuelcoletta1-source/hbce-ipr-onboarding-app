import {
  createHash,
  randomBytes
} from "node:crypto";

import {
  describe,
  expect,
  it,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  sealIdentityDeclaration,
  openIdentityDeclaration
} from "../lib/server/ipr-identity-private-envelope";

const today = "2026-12-02";

const fixture = {
  first_name: "Mario",
  last_name: "Esempio",
  date_of_birth: "1990-01-01",
  nationality: "IT",
  residence_country: "IT",
  document_type: "CIE",
  document_issuer_country: "IT"
};

const raw = JSON.stringify(fixture);

const binding = {
  subjectId: "subject-synthetic-001",
  onboardingId: "onboarding-synthetic-001",
  sessionId: "session-synthetic-001",
  requestId: "request-synthetic-001",
  recordId: "record-synthetic-001",
  keyId: "test-key-v1"
};

const key = randomBytes(32);

function seal() {
  return sealIdentityDeclaration(
    raw,
    binding,
    key,
    today
  );
}

function alter(value: string): string {
  const bytes = Buffer.from(value, "base64url");
  bytes.writeUInt8(bytes.readUInt8(0) ^ 1, 0);
  return bytes.toString("base64url");
}

describe("IPR private identity envelope", () => {
  it("round trips a valid declaration", () => {
    expect(
      openIdentityDeclaration(
        seal(), binding, key, today
      )
    ).toEqual(fixture);
  });

  it("does not expose plaintext in the envelope", () => {
    const output = JSON.stringify(seal());

    expect(output).not.toContain("Mario");
    expect(output).not.toContain("Esempio");
    expect(output).not.toContain("1990-01-01");
  });

  it("uses a random nonce for each encryption", () => {
    const a = seal();
    const b = seal();

    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.ciphertextSha256)
      .not.toBe(b.ciphertextSha256);
  });

  it("uses the expected cryptographic dimensions", () => {
    const envelope = seal();

    expect(
      Buffer.from(envelope.nonce, "base64url").length
    ).toBe(12);

    expect(
      Buffer.from(envelope.tag, "base64url").length
    ).toBe(16);

    expect(envelope.ciphertextSha256)
      .toMatch(/^[a-f0-9]{64}$/);
  });


  it("emits only the V1.1 envelope profile", () => {
    expect(seal().version)
      .toBe("HBCE-IPR-PRIVATE-ENVELOPE-1.1");
  });

  it("rejects a downgraded envelope profile", () => {
    const envelope = seal();

    const downgraded = {
      ...envelope,
      version: "HBCE-IPR-PRIVATE-ENVELOPE-1.0"
    } as unknown as typeof envelope;

    expect(() =>
      openIdentityDeclaration(
        downgraded, binding, key, today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it.each([
    { sessionId: "" },
    { sessionId: "session\\n001" },
    { requestId: "" },
    { requestId: "request\\n001" }
  ])("rejects malformed binding %j", (patch) => {
    expect(() =>
      sealIdentityDeclaration(
        raw,
        { ...binding, ...patch },
        key,
        today
      )
    ).toThrow("INVALID_PRIVATE_BINDING");
  });

  it("rejects a different key", () => {
    expect(() =>
      openIdentityDeclaration(
        seal(), binding, randomBytes(32), today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it.each([
    { subjectId: "foreign-subject" },
    { onboardingId: "foreign-onboarding" },
    { sessionId: "foreign-session" },
    { requestId: "foreign-request" },
    { recordId: "foreign-record" },
    { keyId: "foreign-key" }
  ])("rejects foreign binding %j", (patch) => {
    expect(() =>
      openIdentityDeclaration(
        seal(),
        { ...binding, ...patch },
        key,
        today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it.each([
    "nonce",
    "ciphertext",
    "tag"
  ] as const)("rejects modified %s", (field) => {
    const envelope = seal();

    expect(() =>
      openIdentityDeclaration(
        {
          ...envelope,
          [field]: alter(envelope[field])
        },
        binding,
        key,
        today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it("rejects tampering even with recomputed digest", () => {
    const envelope = seal();
    const ciphertext = alter(envelope.ciphertext);

    const ciphertextSha256 =
      createHash("sha256")
        .update(Buffer.from(ciphertext, "base64url"))
        .digest("hex");

    expect(() =>
      openIdentityDeclaration(
        {
          ...envelope,
          ciphertext,
          ciphertextSha256
        },
        binding,
        key,
        today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it("rejects an incorrect ciphertext digest", () => {
    expect(() =>
      openIdentityDeclaration(
        {
          ...seal(),
          ciphertextSha256: "0".repeat(64)
        },
        binding,
        key,
        today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });

  it.each([0, 16, 31, 33, 64])(
    "rejects invalid key length %s",
    (length) => {
      expect(() =>
        sealIdentityDeclaration(
          raw,
          binding,
          Buffer.alloc(length),
          today
        )
      ).toThrow("INVALID_ENCRYPTION_KEY");
    }
  );

  it("rejects invalid identity declarations", () => {
    expect(() =>
      sealIdentityDeclaration(
        "{}",
        binding,
        key,
        today
      )
    ).toThrow();
  });

  it("rejects duplicate identity fields", () => {
    expect(() =>
      sealIdentityDeclaration(
        '{"first_name":"Mario","first_name":"Altro"}',
        binding,
        key,
        today
      )
    ).toThrow();
  });

  it("rejects ambiguous identifier encoding", () => {
    expect(() =>
      sealIdentityDeclaration(
        raw,
        {
          ...binding,
          subjectId: "subject\n001"
        },
        key,
        today
      )
    ).toThrow("INVALID_PRIVATE_BINDING");
  });

  it("rejects noncanonical base64url", () => {
    const envelope = seal();

    expect(() =>
      openIdentityDeclaration(
        {
          ...envelope,
          tag: envelope.tag + "="
        },
        binding,
        key,
        today
      )
    ).toThrow("PRIVATE_ENVELOPE_REJECTED");
  });
});
