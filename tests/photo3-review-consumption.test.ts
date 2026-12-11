import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  sign
} from "node:crypto";

import {
  REVIEW_PROFILE,
  type ReviewMandate
} from "../lib/server/photo3-review-mandate";

import {
  consumePhoto3ReviewMandate,
  CONSUME_REVIEW_MANDATE_SQL
} from "../lib/server/photo3-review-consumption";

import { stableStringify } from "../lib/ipr-certificate-chain";

const digest = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");

function fixture() {
  const now = Date.now();

  const { privateKey, publicKey } =
    generateKeyPairSync("ed25519");

  const expected = {
    requestId: "TEST-REQUEST",
    reviewerId: "TEST-REVIEWER",
    subjectId: "TEST-SUBJECT",
    onboardingId: "TEST-ONBOARDING",
    acquisitionId: "TEST-ACQUISITION",
    certificate04Sha256: digest("CERT04")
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

  const bytes = Buffer.from(
    REVIEW_PROFILE + "\n" + stableStringify(payload)
  );

  const signed = {
    payload,
    payloadSha256: digest(bytes),
    signature: sign(null, bytes, privateKey)
      .toString("base64url")
  };

  const trust = {
    keyId: payload.operatorKeyId,
    publicKey,
    fingerprint: digest(publicKey.export({
      type: "spki", format: "der"
    })),
    validFrom: new Date(now - 60000).toISOString(),
    validUntil: new Date(now + 600000).toISOString(),
    revoked: false
  };

  const query = vi.fn(async (
    _sql: string,
    _params: string[]
  ): Promise<Record<string, unknown>[]> => [{
    mandate_id: payload.mandateId,
    payload_sha256: signed.payloadSha256
  }]);

  return { signed, expected, trust, query };
}

describe("PHOTO3 persistent consumption adapter", () => {
  it("accepts only exact confirmed consumption", async () => {
    const f = fixture();

    expect(await consumePhoto3ReviewMandate(
      f.signed, f.expected, f.trust, f.query
    )).toBe(true);

    expect(f.query).toHaveBeenCalledTimes(1);

    expect(f.query.mock.calls[0]?.[0])
      .toBe(CONSUME_REVIEW_MANDATE_SQL);
  });

  it("denies a different authenticated reviewer", async () => {
    const f = fixture();

    expect(await consumePhoto3ReviewMandate(
      f.signed,
      { ...f.expected, reviewerId: "OTHER" },
      f.trust,
      f.query
    )).toBe(false);

    expect(f.query).not.toHaveBeenCalled();
  });

  it("denies revoked operator before database access", async () => {
    const f = fixture();

    expect(await consumePhoto3ReviewMandate(
      f.signed,
      f.expected,
      { ...f.trust, revoked: true },
      f.query
    )).toBe(false);

    expect(f.query).not.toHaveBeenCalled();
  });

  it("denies replay when no new row is inserted", async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce([]);

    expect(await consumePhoto3ReviewMandate(
      f.signed, f.expected, f.trust, f.query
    )).toBe(false);
  });

  it("denies an unexpected returned identifier", async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce([{
      mandate_id: "OTHER",
      payload_sha256: f.signed.payloadSha256
    }]);

    expect(await consumePhoto3ReviewMandate(
      f.signed, f.expected, f.trust, f.query
    )).toBe(false);
  });

  it("denies database failure", async () => {
    const f = fixture();

    f.query.mockRejectedValueOnce(
      new Error("DATABASE_UNAVAILABLE")
    );

    expect(await consumePhoto3ReviewMandate(
      f.signed, f.expected, f.trust, f.query
    )).toBe(false);
  });
});
