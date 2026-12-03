import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  generateKeyPairSync
} from "node:crypto";

import {
  CERTIFICATE_PROFILE,
  signGateCertificate,
  verifyGateCertificate,
  type CertificatePayload
} from "../lib/server/ipr-6gate-certificate-crypto";

const keys = generateKeyPairSync("ed25519");

const root: CertificatePayload = {
  protocol: CERTIFICATE_PROFILE,
  certificateId: "CERT-TEST-01",
  issuerKeyId: "TEST-KEY-01",
  subjectId: "SUBJECT-TEST",
  onboardingId: "ONBOARDING-TEST",
  gate: 1,
  issuedAt: "2026-12-03T19:00:00.000Z",
  evidenceSha256: "a".repeat(64),
  previousPayloadSha256: null
};

const expected = {
  subjectId: root.subjectId,
  onboardingId: root.onboardingId,
  issuerKeyId: root.issuerKeyId,
  gate: root.gate,
  previousPayloadSha256: null
};

describe("HBCE certificate authentication", () => {
  it("authenticates the root certificate", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey, expected
    )).toBe(true);
  });

  it("rejects a foreign signing key", () => {
    const foreign = generateKeyPairSync("ed25519");

    const cert = signGateCertificate(
      root, foreign.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey, expected
    )).toBe(false);
  });

  it("rejects modified evidence", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    const modified = {
      ...cert,
      payload: {
        ...cert.payload,
        evidenceSha256: "b".repeat(64)
      }
    };

    expect(verifyGateCertificate(
      modified, keys.publicKey, expected
    )).toBe(false);
  });

  it("rejects modified payload digest", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      {
        ...cert,
        payloadSha256: "f".repeat(64)
      },
      keys.publicKey,
      expected
    )).toBe(false);
  });

  it("rejects another subject", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey,
      { ...expected, subjectId: "OTHER" }
    )).toBe(false);
  });

  it("rejects another onboarding", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey,
      { ...expected, onboardingId: "OTHER" }
    )).toBe(false);
  });

  it("rejects the wrong issuer key identifier", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey,
      { ...expected, issuerKeyId: "OTHER" }
    )).toBe(false);
  });

  it("rejects the wrong gate", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      cert, keys.publicKey,
      { ...expected, gate: 2 }
    )).toBe(false);
  });

  it("requires a predecessor for gate two", () => {
    expect(() => signGateCertificate(
      { ...root, gate: 2 },
      keys.privateKey
    )).toThrow("CERTIFICATE_SIGNING_DENIED");
  });

  it("authenticates a linked certificate", () => {
    const first = signGateCertificate(
      root, keys.privateKey
    );

    const second = signGateCertificate(
      {
        ...root,
        certificateId: "CERT-TEST-02",
        gate: 2,
        previousPayloadSha256: first.payloadSha256
      },
      keys.privateKey
    );

    expect(verifyGateCertificate(
      second,
      keys.publicKey,
      {
        ...expected,
        gate: 2,
        previousPayloadSha256: first.payloadSha256
      }
    )).toBe(true);
  });

  it("rejects an incorrect predecessor", () => {
    const second = signGateCertificate(
      {
        ...root,
        gate: 2,
        previousPayloadSha256: "c".repeat(64)
      },
      keys.privateKey
    );

    expect(verifyGateCertificate(
      second,
      keys.publicKey,
      {
        ...expected,
        gate: 2,
        previousPayloadSha256: "d".repeat(64)
      }
    )).toBe(false);
  });

  it("rejects a malformed signature", () => {
    const cert = signGateCertificate(
      root, keys.privateKey
    );

    expect(verifyGateCertificate(
      { ...cert, signature: "invalid" },
      keys.publicKey,
      expected
    )).toBe(false);
  });
});
