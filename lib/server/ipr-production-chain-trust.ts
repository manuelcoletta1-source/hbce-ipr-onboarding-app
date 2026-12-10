import "server-only";

import type { KeyObject } from "node:crypto";

import {
  verifyGateCertificate,
  type GateNumber,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

export type TrustedIssuer = Readonly<{
  keyId: string;
  publicKey: KeyObject;
  environment: "LAB" | "PRODUCTION";
  validFrom: string;
  validUntil: string;
  revoked: boolean;
}>;

export type ChainContext = Readonly<{
  subjectId: string;
  onboardingId: string;
  expectedGate: GateNumber;
  environment: "LAB" | "PRODUCTION";
  evaluatedAt: string;
}>;

export function verifyTrustedGateChain(
  chain: readonly SignedGateCertificate[],
  issuers: readonly TrustedIssuer[],
  context: ChainContext
): boolean {
  try {
    const now = Date.parse(context.evaluatedAt);

    if (
      !Number.isFinite(now) ||
      ![1, 2, 3, 4, 5, 6].includes(
        context.expectedGate
      ) ||
      chain.length !== context.expectedGate ||
      !["LAB", "PRODUCTION"].includes(
        context.environment
      ) ||
      new Set(issuers.map(i => i.keyId)).size
        !== issuers.length
    ) return false;

    let previous: string | null = null;
    let previousTime = -Infinity;

    const seen = new Set<string>();

    for (let i = 0; i < chain.length; i++) {
      const cert = chain[i];

      if (!cert) return false;

      const p = cert.payload;

      const issuer = issuers.find(
        item => item.keyId === p.issuerKeyId
      );

      if (
        !issuer ||
        issuer.revoked !== false ||
        issuer.environment !== context.environment
      ) return false;

      const issuedAt = Date.parse(p.issuedAt);
      const from = Date.parse(issuer.validFrom);
      const until = Date.parse(issuer.validUntil);

      if (
        !Number.isFinite(issuedAt) ||
        !Number.isFinite(from) ||
        !Number.isFinite(until) ||
        from >= until ||
        issuedAt < from ||
        issuedAt >= until ||
        issuedAt < previousTime ||
        issuedAt > now ||
        seen.has(p.certificateId)
      ) return false;

      if (!verifyGateCertificate(
        cert,
        issuer.publicKey,
        {
          subjectId: context.subjectId,
          onboardingId: context.onboardingId,
          issuerKeyId: issuer.keyId,
          gate: (i + 1) as GateNumber,
          previousPayloadSha256: previous
        }
      )) return false;

      seen.add(p.certificateId);
      previous = cert.payloadSha256;
      previousTime = issuedAt;
    }

    return true;

  } catch {
    return false;
  }
}
