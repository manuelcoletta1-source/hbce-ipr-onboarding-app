import "server-only";

import {
  createHash,
  verify,
  type KeyObject
} from "node:crypto";

import { stableStringify } from "../ipr-certificate-chain";

import type {
  Photo3ReviewScope
} from "./photo3-authenticated-recovery";

export const REVIEW_PROFILE =
  "HBCE-PHOTO3-REVIEW-MANDATE-v1";

export type ReviewMandate = Photo3ReviewScope & {
  protocol: typeof REVIEW_PROFILE;
  mandateId: string;
  operatorKeyId: string;
  reviewerId: string;
  audience: "HBCE-IPR-ONBOARDING";
  environment: "PRODUCTION";
  permission: "PHOTO3_REVIEW_READ";
  issuedAt: string;
  expiresAt: string;
};

export type SignedReviewMandate = {
  payload: ReviewMandate;
  payloadSha256: string;
  signature: string;
};

export type ReviewTrust = {
  keyId: string;
  publicKey: KeyObject;
  fingerprint: string;
  validFrom: string;
  validUntil: string;
  revoked: boolean;
};

const id = /^[A-Za-z0-9._:-]{1,160}$/;
const hash = /^[0-9a-f]{64}$/;

function time(value: string): number {
  const d = new Date(value);

  if (
    !Number.isFinite(d.getTime()) ||
    d.toISOString() !== value
  ) throw new Error("INVALID_TIME");

  return d.getTime();
}

export function verifyReviewMandate(
  signed: SignedReviewMandate,
  expected: Photo3ReviewScope & {
    reviewerId: string;
  },
  trust: ReviewTrust,
  now = Date.now()
): boolean {
  try {
    const p = signed.payload;

    const fields = [
      "protocol", "mandateId", "operatorKeyId",
      "reviewerId", "audience", "environment",
      "permission", "issuedAt", "expiresAt",
      "requestId", "subjectId", "onboardingId",
      "acquisitionId", "certificate04Sha256"
    ];

    if (
      Object.keys(p).sort().join(",") !==
        fields.sort().join(",") ||
      Object.keys(signed).sort().join(",") !==
        "payload,payloadSha256,signature"
    ) return false;

    if (
      p.protocol !== REVIEW_PROFILE ||
      p.permission !== "PHOTO3_REVIEW_READ" ||
      p.audience !== "HBCE-IPR-ONBOARDING" ||
      p.environment !== "PRODUCTION" ||
      p.operatorKeyId !== trust.keyId ||
      trust.revoked !== false
    ) return false;

    for (const value of [
      p.mandateId, p.operatorKeyId, p.reviewerId,
      p.requestId, p.subjectId,
      p.onboardingId, p.acquisitionId
    ]) {
      if (
        typeof value !== "string" ||
        !id.test(value)
      ) return false;
    }

    for (const field of [
      "reviewerId", "requestId", "subjectId",
      "onboardingId", "acquisitionId",
      "certificate04Sha256"
    ] as const) {
      if (p[field] !== expected[field]) return false;
    }

    if (
      !hash.test(p.certificate04Sha256) ||
      !hash.test(signed.payloadSha256) ||
      !hash.test(trust.fingerprint)
    ) return false;

    const issued = time(p.issuedAt);
    const expires = time(p.expiresAt);
    const from = time(trust.validFrom);
    const until = time(trust.validUntil);

    if (
      !Number.isFinite(now) ||
      issued > now ||
      expires <= now ||
      expires <= issued ||
      expires - issued > 300000 ||
      issued < from ||
      now >= until ||
      expires > until
    ) return false;

    if (
      trust.publicKey.type !== "public" ||
      trust.publicKey.asymmetricKeyType !== "ed25519"
    ) return false;

    const actualPin = createHash("sha256")
      .update(trust.publicKey.export({
        type: "spki",
        format: "der"
      })).digest("hex");

    if (actualPin !== trust.fingerprint)
      return false;

    const bytes = Buffer.from(
      REVIEW_PROFILE + "\n" + stableStringify(p),
      "utf8"
    );

    if (
      createHash("sha256").update(bytes).digest("hex")
        !== signed.payloadSha256
    ) return false;

    if (
      typeof signed.signature !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(signed.signature)
    ) return false;

    const signature = Buffer.from(
      signed.signature, "base64url"
    );

    if (
      signature.length !== 64 ||
      signature.toString("base64url") !==
        signed.signature
    ) return false;

    return verify(
      null, bytes, trust.publicKey, signature
    );

  } catch {
    return false;
  }
}
