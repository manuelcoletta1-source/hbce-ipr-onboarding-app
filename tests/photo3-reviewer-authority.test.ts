import {
  describe, expect, it, vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  createReviewerAuthorizer,
  type AuthenticatedReviewer,
  type CanonicalReviewAssignment
} from "../lib/server/photo3-reviewer-authority";

function fixture() {
  const now = Date.now();

  const scope = {
    requestId: "TEST-REQUEST",
    subjectId: "TEST-SUBJECT",
    onboardingId: "TEST-ONBOARDING",
    acquisitionId: "TEST-ACQUISITION",
    certificate04Sha256: "a".repeat(64)
  };

  const reviewer: AuthenticatedReviewer = {
    reviewerId: "TEST-REVIEWER",
    principalSubjectId: "TEST-OPERATOR-SUBJECT",
    tenantId: "TEST-TENANT",
    role: "PHOTO3_REVIEWER",
    authenticatedAt: new Date(
      now - 1000
    ).toISOString(),
    expiresAt: new Date(
      now + 60000
    ).toISOString(),
    revoked: false
  };

  const assignment: CanonicalReviewAssignment = {
    scope: { ...scope },
    tenantId: reviewer.tenantId,
    reviewerId: reviewer.reviewerId,
    permission: "PHOTO3_REVIEW_READ",
    active: true
  };

  const loadAuthenticatedReviewer = vi.fn(
    async (): Promise<AuthenticatedReviewer | null> =>
      reviewer
  );

  const loadCanonicalAssignment = vi.fn(
    async (): Promise<CanonicalReviewAssignment | null> =>
      assignment
  );

  const authorize = createReviewerAuthorizer({
    loadAuthenticatedReviewer,
    loadCanonicalAssignment
  });

  return {
    scope,
    reviewer,
    assignment,
    authorize,
    loadAuthenticatedReviewer,
    loadCanonicalAssignment
  };
}

describe("PHOTO3 reviewer authority boundary", () => {

  it("accepts assigned authenticated reviewer", async () => {
    const f = fixture();

    expect(await f.authorize(f.scope)).toEqual({
      reviewerId: f.reviewer.reviewerId
    });
  });

  it("denies missing authentication", async () => {
    const f = fixture();
    f.loadAuthenticatedReviewer.mockResolvedValue(null);

    expect(await f.authorize(f.scope)).toBeNull();

    expect(f.loadCanonicalAssignment)
      .not.toHaveBeenCalled();
  });

  it("denies revoked reviewer", async () => {
    const f = fixture();
    f.reviewer.revoked = true;
    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies expired session", async () => {
    const f = fixture();

    f.reviewer.expiresAt = new Date(
      Date.now() - 1
    ).toISOString();

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies future authentication", async () => {
    const f = fixture();

    f.reviewer.authenticatedAt = new Date(
      Date.now() + 10000
    ).toISOString();

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies self review", async () => {
    const f = fixture();

    f.reviewer.principalSubjectId =
      f.scope.subjectId;

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies cross tenant assignment", async () => {
    const f = fixture();
    f.assignment.tenantId = "OTHER-TENANT";

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies different assigned reviewer", async () => {
    const f = fixture();
    f.assignment.reviewerId = "OTHER-REVIEWER";

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies inactive assignment", async () => {
    const f = fixture();
    f.assignment.active = false;

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies missing assignment", async () => {
    const f = fixture();

    f.loadCanonicalAssignment
      .mockResolvedValue(null);

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it.each([
    "requestId",
    "subjectId",
    "onboardingId",
    "acquisitionId",
    "certificate04Sha256"
  ] as const)("denies mismatched %s", async key => {
    const f = fixture();

    f.assignment.scope[key] = "OTHER";

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies authentication source failure", async () => {
    const f = fixture();

    f.loadAuthenticatedReviewer
      .mockRejectedValue(new Error("UNAVAILABLE"));

    expect(await f.authorize(f.scope)).toBeNull();
  });

  it("denies assignment source failure", async () => {
    const f = fixture();

    f.loadCanonicalAssignment
      .mockRejectedValue(new Error("UNAVAILABLE"));

    expect(await f.authorize(f.scope)).toBeNull();
  });
});
