import "server-only";

import {
  verifyReviewMandate,
  type SignedReviewMandate,
  type ReviewTrust
} from "./photo3-review-mandate";

import type {
  Photo3ReviewScope
} from "./photo3-authenticated-recovery";

export type ReviewConsumptionQuery = (
  statement: string,
  parameters: string[]
) => Promise<readonly Record<string, unknown>[]>;

export const CONSUME_REVIEW_MANDATE_SQL = `
  INSERT INTO hbce_photo3_review_consumptions (
    mandate_id,
    request_id,
    reviewer_id,
    operator_key_id,
    subject_id,
    onboarding_id,
    acquisition_id,
    certificate04_sha256,
    payload_sha256,
    signature,
    issued_at,
    expires_at
  )
  VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12
  )
  ON CONFLICT DO NOTHING
  RETURNING mandate_id, payload_sha256
`;

// All identity and trust inputs must originate
// from authenticated server-side adapters.

export async function consumePhoto3ReviewMandate(
  input: SignedReviewMandate,
  expected: Photo3ReviewScope & {
    reviewerId: string;
  },
  trust: ReviewTrust,
  query: ReviewConsumptionQuery
): Promise<boolean> {
  try {
    const signed = structuredClone(input);
    const scope = Object.freeze({ ...expected });

    if (!verifyReviewMandate(
      signed, scope, trust
    )) return false;

    const p = signed.payload;

    const rows = await query(
      CONSUME_REVIEW_MANDATE_SQL,
      [
        p.mandateId,
        p.requestId,
        p.reviewerId,
        p.operatorKeyId,
        p.subjectId,
        p.onboardingId,
        p.acquisitionId,
        p.certificate04Sha256,
        signed.payloadSha256,
        signed.signature,
        p.issuedAt,
        p.expiresAt
      ]
    );

    return (
      rows.length === 1 &&
      rows[0]?.mandate_id === p.mandateId &&
      rows[0]?.payload_sha256 === signed.payloadSha256
    );

  } catch {
    return false;
  }
}
