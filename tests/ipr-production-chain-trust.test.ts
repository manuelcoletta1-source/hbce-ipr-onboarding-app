import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generateKeyPairSync } from "node:crypto";

import {
  CERTIFICATE_PROFILE,
  signGateCertificate,
  type GateNumber,
  type SignedGateCertificate
} from "../lib/server/ipr-6gate-certificate-crypto";

import {
  verifyTrustedGateChain,
  type TrustedIssuer,
  type ChainContext
} from "../lib/server/ipr-production-chain-trust";

const keys = generateKeyPairSync("ed25519");

const issuer: TrustedIssuer = {
  keyId: "TEST-PRODUCTION-ISSUER",
  publicKey: keys.publicKey,
  environment: "PRODUCTION",
  validFrom: "2026-01-01T00:00:00.000Z",
  validUntil: "2027-01-01T00:00:00.000Z",
  revoked: false
};

const context: ChainContext = {
  subjectId: "SYNTHETIC-SUBJECT",
  onboardingId: "SYNTHETIC-ONBOARDING",
  environment: "PRODUCTION",
  expectedGate: 6,
  evaluatedAt: "2026-12-10T18:00:00.000Z"
};

function makeChain() {
  const chain: SignedGateCertificate[] = [];

  for (let gate = 1; gate <= 6; gate++) {
    chain.push(signGateCertificate({
      protocol: CERTIFICATE_PROFILE,
      certificateId: `SYNTHETIC-CERT-${gate}`,
      issuerKeyId: issuer.keyId,
      subjectId: context.subjectId,
      onboardingId: context.onboardingId,
      gate: gate as GateNumber,
      issuedAt: "2026-12-10T12:00:00.000Z",
      evidenceSha256: "a".repeat(64),
      previousPayloadSha256:
        chain.at(-1)?.payloadSha256 ?? null
    }, keys.privateKey));
  }

  return chain;
}

describe("HBCE Production Chain Trust", () => {
  it("verifies all six certificates", () => {
    expect(verifyTrustedGateChain(
      makeChain(), [issuer], context
    )).toBe(true);
  });

  it("rejects incomplete chains", () => {
    expect(verifyTrustedGateChain(
      makeChain().slice(0, 5), [issuer], context
    )).toBe(false);
  });

  it("rejects reordered certificates", () => {
    const chain = makeChain().reverse();
    expect(verifyTrustedGateChain(
      chain, [issuer], context
    )).toBe(false);
  });

  it("rejects tampered historical evidence", () => {
    const chain = makeChain();
    const original = chain[1];

    if (!original) {
      throw new Error("TEST_CERTIFICATE_REQUIRED");
    }

    chain[1] = {
      ...original,
      payload: {
        ...original.payload,
        evidenceSha256: "b".repeat(64)
      }
    };
    expect(verifyTrustedGateChain(
      chain, [issuer], context
    )).toBe(false);
  });

  it("rejects laboratory issuers in production", () => {
    expect(verifyTrustedGateChain(
      makeChain(),
      [{ ...issuer, environment: "LAB" }],
      context
    )).toBe(false);
  });

  it("rejects revoked issuers", () => {
    expect(verifyTrustedGateChain(
      makeChain(),
      [{ ...issuer, revoked: true }],
      context
    )).toBe(false);
  });

  it("rejects unknown issuers", () => {
    expect(verifyTrustedGateChain(
      makeChain(), [], context
    )).toBe(false);
  });

  it("rejects ambiguous key identifiers", () => {
    expect(verifyTrustedGateChain(
      makeChain(), [issuer, issuer], context
    )).toBe(false);
  });

  it("rejects another subject", () => {
    expect(verifyTrustedGateChain(
      makeChain(), [issuer],
      { ...context, subjectId: "OTHER" }
    )).toBe(false);
  });

  it("rejects issuance outside key validity", () => {
    expect(verifyTrustedGateChain(
      makeChain(),
      [{
        ...issuer,
        validUntil: "2026-06-01T00:00:00.000Z"
      }],
      context
    )).toBe(false);
  });

  it("rejects certificates from the future", () => {
    expect(verifyTrustedGateChain(
      makeChain(), [issuer],
      {
        ...context,
        evaluatedAt: "2026-12-09T12:00:00.000Z"
      }
    )).toBe(false);
  });

  it("rejects a foreign public key", () => {
    const foreign = generateKeyPairSync("ed25519");
    expect(verifyTrustedGateChain(
      makeChain(),
      [{ ...issuer, publicKey: foreign.publicKey }],
      context
    )).toBe(false);
  });
});
