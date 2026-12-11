import "server-only";

import type {
  Photo3ReviewScope
} from "./photo3-authenticated-recovery";

import type {
  ReviewAuthorityDependencies
} from "./photo3-review-authority";

// Trusted server-side inputs only.
// This contract does not authenticate credentials.

export type AuthenticatedReviewer = {
  reviewerId: string;
  principalSubjectId: string;
  tenantId: string;
  role: "PHOTO3_REVIEWER";
  authenticatedAt: string;
  expiresAt: string;
  revoked: boolean;
};

export type CanonicalReviewAssignment = {
  scope: Photo3ReviewScope;
  tenantId: string;
  reviewerId: string;
  permission: "PHOTO3_REVIEW_READ";
  active: boolean;
};

export type ReviewerAuthoritySources = {
  loadAuthenticatedReviewer():
    Promise<AuthenticatedReviewer | null>;

  loadCanonicalAssignment(
    scope: Photo3ReviewScope
  ): Promise<CanonicalReviewAssignment | null>;
};

const identifier = /^[A-Za-z0-9._:-]{1,160}$/;

function time(value: string): number {
  const d = new Date(value);

  if (
    !Number.isFinite(d.getTime()) ||
    d.toISOString() !== value
  ) throw new Error("INVALID_TIME");

  return d.getTime();
}

export function createReviewerAuthorizer(
  sources: ReviewerAuthoritySources
): ReviewAuthorityDependencies["authorizeReviewer"] {

  return async input => {
    try {
      const scope = Object.freeze({ ...input });

      for (const id of [
        scope.requestId,
        scope.subjectId,
        scope.onboardingId,
        scope.acquisitionId
      ]) {
        if (
          typeof id !== "string" ||
          !identifier.test(id)
        ) return null;
      }

      if (
        typeof scope.certificate04Sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(
          scope.certificate04Sha256
        )
      ) return null;

      const loaded =
        await sources.loadAuthenticatedReviewer();

      if (!loaded) return null;

      const reviewer = Object.freeze({
        ...loaded
      });

      for (const id of [
        reviewer.reviewerId,
        reviewer.principalSubjectId,
        reviewer.tenantId
      ]) {
        if (
          typeof id !== "string" ||
          !identifier.test(id)
        ) return null;
      }

      if (
        reviewer.role !== "PHOTO3_REVIEWER" ||
        reviewer.revoked !== false ||
        reviewer.principalSubjectId === scope.subjectId
      ) return null;

      const authenticatedAt =
        time(reviewer.authenticatedAt);

      const expiresAt =
        time(reviewer.expiresAt);

      const now = Date.now();

      if (
        authenticatedAt > now ||
        expiresAt <= now ||
        expiresAt <= authenticatedAt
      ) return null;

      const assignment =
        await sources.loadCanonicalAssignment(scope);

      if (
        !assignment ||
        assignment.active !== true ||
        assignment.permission !==
          "PHOTO3_REVIEW_READ" ||
        assignment.tenantId !== reviewer.tenantId ||
        assignment.reviewerId !== reviewer.reviewerId
      ) return null;

      for (const key of [
        "requestId",
        "subjectId",
        "onboardingId",
        "acquisitionId",
        "certificate04Sha256"
      ] as const) {
        if (
          assignment.scope[key] !== scope[key]
        ) return null;
      }

      if (Date.now() >= expiresAt) return null;

      return Object.freeze({
        reviewerId: reviewer.reviewerId
      });

    } catch {
      return null;
    }
  };
}
