import {
  describe, expect, it, vi
} from "vitest";

import { generateKeyPairSync } from "node:crypto";

vi.mock("server-only", () => ({}));

vi.mock(
  "../lib/server/photo3-review-mandate",
  () => ({
    verifyReviewMandate: vi.fn()
  })
);

vi.mock(
  "../lib/server/photo3-review-consumption",
  () => ({
    consumePhoto3ReviewMandate: vi.fn()
  })
);

vi.mock(
  "../lib/server/photo3-authenticated-recovery",
  () => ({
    withRecoveredPhoto3: vi.fn()
  })
);

import {
  verifyReviewMandate,
  type SignedReviewMandate
} from "../lib/server/photo3-review-mandate";

import {
  consumePhoto3ReviewMandate
} from "../lib/server/photo3-review-consumption";

import {
  withRecoveredPhoto3
} from "../lib/server/photo3-authenticated-recovery";

import {
  withAuthorizedPhoto3Review,
  type ReviewAuthorityDependencies
} from "../lib/server/photo3-review-authority";

function fixture() {
  vi.resetAllMocks();

  const scope = {
    requestId: "TEST-REQUEST",
    subjectId: "TEST-SUBJECT",
    onboardingId: "TEST-ONBOARDING",
    acquisitionId: "TEST-ACQUISITION",
    certificate04Sha256: "a".repeat(64)
  };

  const signed: SignedReviewMandate = {
    payload: {
      ...scope,
      protocol: "HBCE-PHOTO3-REVIEW-MANDATE-v1",
      mandateId: "TEST-MANDATE",
      operatorKeyId: "TEST-OPERATOR",
      reviewerId: "TEST-REVIEWER",
      audience: "HBCE-IPR-ONBOARDING",
      environment: "PRODUCTION",
      permission: "PHOTO3_REVIEW_READ",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(
        Date.now() + 60000
      ).toISOString()
    },
    payloadSha256: "b".repeat(64),
    signature: "SYNTHETIC"
  };

  const { publicKey } =
    generateKeyPairSync("ed25519");

  const trust = {
    keyId: "TEST-OPERATOR",
    publicKey,
    fingerprint: "c".repeat(64),
    validFrom: new Date(
      Date.now() - 60000
    ).toISOString(),
    validUntil: new Date(
      Date.now() + 60000
    ).toISOString(),
    revoked: false
  };

  const authorizeReviewer = vi.fn(
    async (): Promise<{
      reviewerId: string
    } | null> => ({
      reviewerId: "TEST-REVIEWER"
    })
  );

  const loadReviewTrust = vi.fn(
    async (): Promise<typeof trust | null> =>
      trust
  );

  const unavailable = async (): Promise<never> => {
    throw new Error("SYNTHETIC_ONLY");
  };

  const deps: ReviewAuthorityDependencies = {
    authorizeReviewer,
    loadReviewTrust,
    query: vi.fn(async () => []),
    loadCanonicalBundle: unavailable,
    loadTrustedIssuers: unavailable,
    readPrivateEnvelope: unavailable,
    loadCustodyKey: unavailable,
    appendAudit: vi.fn(async () => {})
  };

  const review = vi.fn(async () => {});

  vi.mocked(verifyReviewMandate)
    .mockImplementation(
      (m, expected, t) =>
        m.payload.reviewerId ===
          expected.reviewerId &&
        !t.revoked
    );

  vi.mocked(consumePhoto3ReviewMandate)
    .mockResolvedValue(true);

  vi.mocked(withRecoveredPhoto3)
    .mockImplementation(
      async (s, recovery, callback) => {
        if (!(await recovery.consumeReviewMandate(s))) {
          throw new Error("DENIED");
        }

        if (!(await recovery.revalidateReviewAuthority(s))) {
          throw new Error("DENIED");
        }

        await callback([]);
      }
    );

  const run = () => withAuthorizedPhoto3Review(
    scope, signed, deps, review
  );

  return {
    run,
    review,
    authorizeReviewer,
    loadReviewTrust
  };
}

describe("PHOTO3 review authority composition", () => {
  it("composes authenticated review", async () => {
    const f = fixture();
    await f.run();
    expect(f.review).toHaveBeenCalledTimes(1);
    expect(consumePhoto3ReviewMandate)
      .toHaveBeenCalledTimes(1);
  });

  it("denies missing reviewer", async () => {
    const f = fixture();
    f.authorizeReviewer.mockResolvedValue(null);
    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );
    expect(f.review).not.toHaveBeenCalled();
  });

  it("denies mismatched reviewer", async () => {
    const f = fixture();
    f.authorizeReviewer.mockResolvedValue({
      reviewerId: "OTHER"
    });
    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );
    expect(f.review).not.toHaveBeenCalled();
  });

  it("denies missing trust", async () => {
    const f = fixture();
    f.loadReviewTrust.mockResolvedValue(null);
    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );
    expect(f.review).not.toHaveBeenCalled();
  });

  it("denies invalid mandate", async () => {
    const f = fixture();
    vi.mocked(verifyReviewMandate)
      .mockReturnValue(false);
    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );
    expect(f.review).not.toHaveBeenCalled();
  });

  it("denies unsuccessful consumption", async () => {
    const f = fixture();
    vi.mocked(consumePhoto3ReviewMandate)
      .mockResolvedValue(false);
    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );
    expect(f.review).not.toHaveBeenCalled();
  });

  it("denies authority lost before presentation", async () => {
    const f = fixture();

    f.authorizeReviewer
      .mockResolvedValueOnce({
        reviewerId: "TEST-REVIEWER"
      })
      .mockResolvedValueOnce({
        reviewerId: "TEST-REVIEWER"
      })
      .mockResolvedValueOnce({
        reviewerId: "TEST-REVIEWER"
      })
      .mockResolvedValueOnce(null);

    await expect(f.run()).rejects.toThrow(
      "PHOTO3_RECOVERY_DENIED"
    );

    expect(f.review).not.toHaveBeenCalled();
  });
});
