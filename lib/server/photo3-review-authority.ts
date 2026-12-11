import "server-only";

import {
  verifyReviewMandate,
  type SignedReviewMandate,
  type ReviewTrust
} from "./photo3-review-mandate";

import {
  consumePhoto3ReviewMandate,
  type ReviewConsumptionQuery
} from "./photo3-review-consumption";

import {
  withRecoveredPhoto3,
  type Photo3ReviewScope,
  type Photo3RecoveryDependencies,
  type Photo3RecoveredImage
} from "./photo3-authenticated-recovery";

export type ReviewAuthorityDependencies = Omit<
  Photo3RecoveryDependencies,
  "consumeReviewMandate" |
  "revalidateReviewAuthority"
> & {
  authorizeReviewer(
    scope: Photo3ReviewScope
  ): Promise<{ reviewerId: string } | null>;

  loadReviewTrust(
    keyId: string
  ): Promise<ReviewTrust | null>;

  query: ReviewConsumptionQuery;
};

export async function withAuthorizedPhoto3Review(
  input: Photo3ReviewScope,
  mandate: SignedReviewMandate,
  deps: ReviewAuthorityDependencies,
  review: (
    images: readonly Photo3RecoveredImage[]
  ) => Promise<void>
): Promise<void> {
  try {
    const scope = Object.freeze({ ...input });
    const signed = structuredClone(mandate);

    async function resolveAuthority() {
      const reviewer =
        await deps.authorizeReviewer(scope);

      if (!reviewer) return null;

      const expected = {
        ...scope,
        reviewerId: reviewer.reviewerId
      };

      const trust = await deps.loadReviewTrust(
        signed.payload.operatorKeyId
      );

      if (
        !trust ||
        !verifyReviewMandate(
          signed, expected, trust
        )
      ) return null;

      return { expected, trust };
    }

    if (!(await resolveAuthority())) {
      throw new Error("DENIED");
    }

    await withRecoveredPhoto3(
      scope,
      {
        consumeReviewMandate: async () => {
          const authority =
            await resolveAuthority();

          if (!authority) return false;

          return consumePhoto3ReviewMandate(
            signed,
            authority.expected,
            authority.trust,
            deps.query
          );
        },

        revalidateReviewAuthority: async () =>
          (await resolveAuthority()) !== null,

        loadCanonicalBundle: s =>
          deps.loadCanonicalBundle(s),

        loadTrustedIssuers: () =>
          deps.loadTrustedIssuers(),

        readPrivateEnvelope: (a, s) =>
          deps.readPrivateEnvelope(a, s),

        loadCustodyKey: id =>
          deps.loadCustodyKey(id),

        appendAudit: event =>
          deps.appendAudit(event)
      },
      async images => {
        if (!(await resolveAuthority())) {
          throw new Error("DENIED");
        }

        await review(images);
      }
    );

  } catch {
    throw new Error("PHOTO3_RECOVERY_DENIED");
  }
}
