import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  generateKeyPairSync,
  createHash,
  randomUUID,
  sign
} from "node:crypto";

import {
  REVIEW_PROFILE,
  verifyReviewMandate,
  type ReviewMandate
} from "../lib/server/photo3-review-mandate";

import {
  stableStringify
} from "../lib/ipr-certificate-chain";

const digest = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");

function fixture() {
  const now = Date.now();

  const { publicKey, privateKey } =
    generateKeyPairSync("ed25519");

  const expected = {
    reviewerId: "TEST-REVIEWER",
    requestId: "TEST-REQUEST",
    subjectId: "TEST-SUBJECT",
    onboardingId: "TEST-ONBOARDING",
    acquisitionId: "TEST-ACQUISITION",
    certificate04Sha256: digest("TEST-CERT04")
  };

  const payload: ReviewMandate = {
    ...expected,
    protocol: REVIEW_PROFILE,
    mandateId: randomUUID(),
    operatorKeyId: "TEST-OPERATOR",
    audience: "HBCE-IPR-ONBOARDING",
    environment: "PRODUCTION",
    permission: "PHOTO3_REVIEW_READ",
    issuedAt: new Date(now - 1000).toISOString(),
    expiresAt: new Date(now + 60000).toISOString()
  };

  const trust = {
    keyId: "TEST-OPERATOR",
    publicKey,
    fingerprint: digest(publicKey.export({
      type: "spki", format: "der"
    })),
    validFrom: new Date(now - 60000).toISOString(),
    validUntil: new Date(now + 3600000).toISOString(),
    revoked: false
  };

  function signed(p = payload) {
    const bytes = Buffer.from(
      REVIEW_PROFILE + "\n" + stableStringify(p)
    );

    return {
      payload: p,
      payloadSha256: digest(bytes),
      signature: sign(null, bytes, privateKey)
        .toString("base64url")
    };
  }

  return { now, expected, payload, trust, signed };
}

describe("PHOTO3 review mandate", () => {
  it("accepts exact scoped authority", () => {
    const f = fixture();
    expect(verifyReviewMandate(
      f.signed(), f.expected, f.trust, f.now
    )).toBe(true);
  });

  it.each([
    "reviewerId", "requestId", "subjectId",
    "onboardingId", "acquisitionId",
    "certificate04Sha256"
  ] as const)("denies mismatched %s", field => {
    const f = fixture();

    expect(verifyReviewMandate(
      f.signed(),
      { ...f.expected, [field]: "OTHER" },
      f.trust, f.now
    )).toBe(false);
  });

  it("denies expired mandates", () => {
    const f = fixture();
    expect(verifyReviewMandate(
      f.signed(), f.expected, f.trust,
      f.now + 60001
    )).toBe(false);
  });

  it("denies excessive validity", () => {
    const f = fixture();

    const p = {
      ...f.payload,
      expiresAt: new Date(
        f.now + 600000
      ).toISOString()
    };

    expect(verifyReviewMandate(
      f.signed(p), f.expected, f.trust, f.now
    )).toBe(false);
  });

  it("denies revoked operator", () => {
    const f = fixture();
    expect(verifyReviewMandate(
      f.signed(), f.expected,
      { ...f.trust, revoked: true }, f.now
    )).toBe(false);
  });

  it("denies incorrect public key pin", () => {
    const f = fixture();
    expect(verifyReviewMandate(
      f.signed(), f.expected,
      { ...f.trust, fingerprint: digest("OTHER") },
      f.now
    )).toBe(false);
  });

  it("denies modified signature", () => {
    const f = fixture();
    const s = f.signed();
    const signature =
      (s.signature.startsWith("A") ? "B" : "A") +
      s.signature.slice(1);

    expect(verifyReviewMandate(
      { ...s, signature },
      f.expected, f.trust, f.now
    )).toBe(false);
  });
});
