import {
  describe,
  expect,
  it,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  generateKeyPairSync
} from "node:crypto";

import {
  RECOVERY_PROFILE,
  signRecoveryAuthorization,
  verifyRecoveryAuthorization,
  type RecoveryPayload
} from "../lib/server/ipr-recovery-crypto";

const { privateKey, publicKey } =
  generateKeyPairSync("ed25519");

const payload: RecoveryPayload = {
  protocol: RECOVERY_PROFILE,
  authorizationId: "recovery_SYNTHETIC",
  onboardingId: "onb_SYNTHETIC",
  subjectId: "sub_SYNTHETIC",
  sourceSessionId: "session_SYNTHETIC",
  certificate01Id: "cert_SYNTHETIC",
  certificate01Sha256: "a".repeat(64),
  operatorKeyId: "TEST-OPERATOR",
  scope: "CONTACT_RECONCILIATION",
  identityEvidenceSha256: "b".repeat(64),
  expectedEmailDigest: "c".repeat(64),
  expectedPhoneDigest: "d".repeat(64),
  lookupKeyId: "TEST-LOOKUP",
  challengeSha256: "e".repeat(64),
  authorizedAt: "2026-12-04T16:00:00.000Z",
  expiresAt: "2026-12-04T16:15:00.000Z"
};

const now =
  new Date("2026-12-04T16:05:00.000Z");

const envelope =
  signRecoveryAuthorization(payload, privateKey);

describe("IPR Recovery Authorization", () => {

  it("accepts valid signed authorization", () => {
    expect(
      verifyRecoveryAuthorization(
        envelope, publicKey, payload, now
      )
    ).toBe(true);
  });

  it("rejects foreign operator key", () => {
    const foreign =
      generateKeyPairSync("ed25519").publicKey;

    expect(
      verifyRecoveryAuthorization(
        envelope, foreign, payload, now
      )
    ).toBe(false);
  });

  it("rejects expired authorization", () => {
    expect(
      verifyRecoveryAuthorization(
        envelope,
        publicKey,
        payload,
        new Date(payload.expiresAt)
      )
    ).toBe(false);
  });

  it("rejects future authorization", () => {
    expect(
      verifyRecoveryAuthorization(
        envelope,
        publicKey,
        payload,
        new Date("2026-12-04T15:59:00.000Z")
      )
    ).toBe(false);
  });

  it("rejects foreign subject", () => {
    expect(
      verifyRecoveryAuthorization(
        envelope,
        publicKey,
        { ...payload, subjectId: "sub_OTHER" },
        now
      )
    ).toBe(false);
  });

  it("rejects altered certificate binding", () => {
    expect(
      verifyRecoveryAuthorization(
        envelope,
        publicKey,
        {
          ...payload,
          certificate01Sha256: "f".repeat(64)
        },
        now
      )
    ).toBe(false);
  });

  it("rejects altered authorized contact", () => {
    expect(
      verifyRecoveryAuthorization(
        {
          ...envelope,
          payload: {
            ...payload,
            expectedEmailDigest: "f".repeat(64)
          }
        },
        publicKey,
        payload,
        now
      )
    ).toBe(false);
  });

  it("rejects excessive recovery lifetime", () => {
    expect(() =>
      signRecoveryAuthorization({
        ...payload,
        expiresAt: "2026-12-04T16:16:00.000Z"
      }, privateKey)
    ).toThrow("RECOVERY_TTL_INVALID");
  });

  it("rejects additional payload fields", () => {
    expect(() =>
      signRecoveryAuthorization({
        ...payload,
        unauthorized: true
      } as RecoveryPayload, privateKey)
    ).toThrow("RECOVERY_PAYLOAD_INVALID");
  });

  it("rejects altered payload digest", () => {
    expect(
      verifyRecoveryAuthorization(
        {
          ...envelope,
          payloadSha256: "0".repeat(64)
        },
        publicKey,
        payload,
        now
      )
    ).toBe(false);
  });
});
