import {
  describe, expect, it, vi
} from "vitest";

import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  sign
} from "node:crypto";

vi.mock("server-only", () => ({}));

vi.mock(
  "../lib/server/photo3-authenticated-recovery",
  () => ({
    withRecoveredPhoto3: vi.fn()
  })
);

import {
  stableStringify
} from "../lib/ipr-certificate-chain";

import {
  REVIEW_PROFILE,
  type ReviewMandate,
  type SignedReviewMandate,
  type ReviewTrust
} from "../lib/server/photo3-review-mandate";

import {
  withRecoveredPhoto3
} from "../lib/server/photo3-authenticated-recovery";

import {
  withAuthorizedPhoto3Review,
  type ReviewAuthorityDependencies
} from "../lib/server/photo3-review-authority";

const digest = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");

function fixture() {
  vi.resetAllMocks();

  const now = Date.now();

  const { privateKey, publicKey } =
    generateKeyPairSync("ed25519");

  const scope = {
    requestId: "TEST-REQUEST",
    subjectId: "TEST-SUBJECT",
    onboardingId: "TEST-ONBOARDING",
    acquisitionId: "TEST-ACQUISITION",
    certificate04Sha256: digest("CERT04")
  };

  const payload: ReviewMandate = {
    ...scope,
    protocol: REVIEW_PROFILE,
    mandateId: randomUUID(),
    operatorKeyId: "TEST-OPERATOR",
    reviewerId: "TEST-REVIEWER",
    audience: "HBCE-IPR-ONBOARDING",
    environment: "PRODUCTION",
    permission: "PHOTO3_REVIEW_READ",
    issuedAt: new Date(
      now - 1000
    ).toISOString(),
    expiresAt: new Date(
      now + 60000
    ).toISOString()
  };

  const bytes = Buffer.from(
    REVIEW_PROFILE + "\n" +
    stableStringify(payload),
    "utf8"
  );

  const signed: SignedReviewMandate = {
    payload,
    payloadSha256: digest(bytes),
    signature: sign(
      null, bytes, privateKey
    ).toString("base64url")
  };

  const trust: ReviewTrust = {
    keyId: payload.operatorKeyId,
    publicKey,
    fingerprint: digest(
      publicKey.export({
        type: "spki",
        format: "der"
      })
    ),
    validFrom: new Date(
      now - 60000
    ).toISOString(),
    validUntil: new Date(
      now + 600000
    ).toISOString(),
    revoked: false
  };

  let consumed = false;

  const query = vi.fn(async (
    _sql: string,
    _params: string[]
  ): Promise<Record<string, unknown>[]> => {
    if (consumed) return [];

    consumed = true;

    return [{
      mandate_id: payload.mandateId,
      payload_sha256: signed.payloadSha256
    }];
  });

  const authorizeReviewer = vi.fn(async () => ({
    reviewerId: "TEST-REVIEWER"
  }));

  const loadReviewTrust = vi.fn(
    async (): Promise<ReviewTrust> => ({
      ...trust
    })
  );

  const unavailable = async (): Promise<never> => {
    throw new Error("SYNTHETIC_ONLY");
  };

  const deps: ReviewAuthorityDependencies = {
    authorizeReviewer,
    loadReviewTrust,
    query,
    loadCanonicalBundle: unavailable,
    loadTrustedIssuers: unavailable,
    readPrivateEnvelope: unavailable,
    loadCustodyKey: unavailable,
    appendAudit: vi.fn(async () => {})
  };

  vi.mocked(withRecoveredPhoto3)
    .mockImplementation(
      async (s, recovery, callback) => {
        if (
          !(await recovery.consumeReviewMandate(s))
        ) throw new Error("DENIED");

        if (
          !(await recovery.revalidateReviewAuthority(s))
        ) throw new Error("DENIED");

        await callback([]);
      }
    );

  const review = vi.fn(async () => {});

  const run = () => withAuthorizedPhoto3Review(
    scope, signed, deps, review
  );

  return {
    run,
    review,
    signed,
    trust,
    query,
    loadReviewTrust
  };
}

describe(
  "PHOTO3 authority cryptographic integration",
  () => {

    it("accepts a real signed scoped mandate", async () => {
      const f = fixture();

      await f.run();

      expect(f.query)
        .toHaveBeenCalledTimes(1);

      expect(f.review)
        .toHaveBeenCalledTimes(1);
    });

    it("denies an invalid signature before consumption", async () => {
      const f = fixture();

      f.signed.signature =
        Buffer.alloc(64).toString("base64url");

      await expect(f.run()).rejects.toThrow(
        "PHOTO3_RECOVERY_DENIED"
      );

      expect(f.query)
        .not.toHaveBeenCalled();

      expect(f.review)
        .not.toHaveBeenCalled();
    });

    it("denies repeated mandate consumption", async () => {
      const f = fixture();

      await f.run();

      await expect(f.run()).rejects.toThrow(
        "PHOTO3_RECOVERY_DENIED"
      );

      expect(f.query)
        .toHaveBeenCalledTimes(2);

      expect(f.review)
        .toHaveBeenCalledTimes(1);
    });

    it("denies revoked trust after consumption", async () => {
      const f = fixture();

      f.loadReviewTrust
        .mockResolvedValueOnce({
          ...f.trust,
          revoked: false
        })
        .mockResolvedValueOnce({
          ...f.trust,
          revoked: false
        })
        .mockResolvedValue({
          ...f.trust,
          revoked: true
        });

      await expect(f.run()).rejects.toThrow(
        "PHOTO3_RECOVERY_DENIED"
      );

      expect(f.query)
        .toHaveBeenCalledTimes(1);

      expect(f.review)
        .not.toHaveBeenCalled();
    });
  }
);
