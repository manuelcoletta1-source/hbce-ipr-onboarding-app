import {
  describe,
  expect,
  it,
  beforeEach,
  afterEach,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  createDecipheriv,
  createHash
} from "node:crypto";

import {
  sealVerifiedContact,
  type ContactBinding
} from "../lib/server/ipr-contact-crypto";

const binding: ContactBinding = {
  contactRecordId: "contact_SYNTHETIC",
  subjectId: "sub_SYNTHETIC",
  onboardingId: "onb_SYNTHETIC",
  sessionId: "session_SYNTHETIC",
  eventId: "evt_SYNTHETIC",
  channel: "EMAIL",
  verificationEvidenceSha256: "c".repeat(64),
  verifiedAt: "2026-12-04T15:00:00.000Z"
};

const email = "test@example.invalid";

beforeEach(() => {
  vi.stubEnv(
    "HBCE_CONTACT_CUSTODY_KEY",
    "a".repeat(64)
  );
  vi.stubEnv(
    "HBCE_CONTACT_LOOKUP_KEY",
    "b".repeat(64)
  );
  vi.stubEnv(
    "HBCE_CONTACT_CUSTODY_KEY_ID",
    "TEST-CUSTODY"
  );
  vi.stubEnv(
    "HBCE_CONTACT_LOOKUP_KEY_ID",
    "TEST-LOOKUP"
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("HBCE Contact Cryptographic Engine", () => {
  it("does not expose plaintext contact", () => {
    const sealed = sealVerifiedContact(
      email, binding
    );

    expect(
      JSON.stringify(sealed)
    ).not.toContain(email);
  });

  it("creates an exact envelope digest", () => {
    const sealed = sealVerifiedContact(
      email, binding
    );

    expect(sealed.envelopeSha256).toBe(
      createHash("sha256")
        .update(sealed.encryptedEnvelope)
        .digest("hex")
    );
  });

  it("uses randomized encryption", () => {
    const a = sealVerifiedContact(email, binding);
    const b = sealVerifiedContact(email, binding);

    expect(a.envelopeSha256)
      .not.toBe(b.envelopeSha256);
  });

  it("provides stable scoped contact lookup", () => {
    const a = sealVerifiedContact(email, binding);
    const b = sealVerifiedContact(email, binding);

    expect(a.lookupDigest).toBe(b.lookupDigest);
  });

  it("separates lookup by individual position", () => {
    const a = sealVerifiedContact(email, binding);

    const b = sealVerifiedContact(email, {
      ...binding,
      subjectId: "sub_OTHER"
    });

    expect(a.lookupDigest).not.toBe(b.lookupDigest);
  });

  it("rejects invalid phone", () => {
    expect(() =>
      sealVerifiedContact("123", {
        ...binding,
        channel: "PHONE"
      })
    ).toThrow();
  });

  it("rejects identical cryptographic keys", () => {
    vi.stubEnv(
      "HBCE_CONTACT_LOOKUP_KEY",
      "a".repeat(64)
    );

    expect(() =>
      sealVerifiedContact(email, binding)
    ).toThrow("CONTACT_KEY_SEPARATION_FAILED");
  });

  it("rejects missing lookup dependency", () => {
    vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY", "");

    expect(() =>
      sealVerifiedContact(email, binding)
    ).toThrow();
  });

  it("supports authenticated decryption", () => {
    const sealed = sealVerifiedContact(email, binding);
    const e = JSON.parse(sealed.encryptedEnvelope);

    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from("a".repeat(64), "hex"),
      Buffer.from(e.nonce, "base64url")
    );

    decipher.setAAD(Buffer.from(e.aad));
    decipher.setAuthTag(
      Buffer.from(e.authTag, "base64url")
    );

    const recovered = Buffer.concat([
      decipher.update(
        Buffer.from(e.ciphertext, "base64url")
      ),
      decipher.final()
    ]);

    expect(recovered.toString("utf8")).toBe(email);
    recovered.fill(0);
  });

  it("rejects altered authenticated metadata", () => {
    const sealed = sealVerifiedContact(email, binding);
    const e = JSON.parse(sealed.encryptedEnvelope);

    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from("a".repeat(64), "hex"),
      Buffer.from(e.nonce, "base64url")
    );

    decipher.setAAD(
      Buffer.from(e.aad + "ALTERED")
    );

    decipher.setAuthTag(
      Buffer.from(e.authTag, "base64url")
    );

    decipher.update(
      Buffer.from(e.ciphertext, "base64url")
    );

    expect(() => decipher.final()).toThrow();
  });
});
