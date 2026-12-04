import {
  describe,
  expect,
  it
} from "vitest";

import {
  generateKeyPairSync
} from "node:crypto";

import {
  IOSPACE_PROTOCOL,
  MATRIX_SIX_FRAMEWORKS,
  type IprIospacePayload
} from "../lib/ipr-iospace-contract";

import {
  signIospaceHandoff,
  verifyIospaceHandoff
} from "../lib/ipr-iospace-crypto";

const keys = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");

const issuer = "HBCE-V4-TEST-ISSUER";

const now = new Date();

const payload: IprIospacePayload = {
  protocol: IOSPACE_PROTOCOL,
  handoffId: "test_handoff",
  humanIpr: "IPR-123456789ABC",
  subjectId: "test_subject",
  onboardingId: "test_onboarding",
  certificate05Id: "test_cert05",
  certificate05Sha256: "a".repeat(64),
  certificate06Id: "test_cert06",
  certificate06Sha256: "b".repeat(64),
  runtimeIpr: "IPR-AI-0001",
  audience: "HBCE-JOKER-C2",
  scope: "JOKER_C2_ACCESS",
  issuedAt: now.toISOString(),
  expiresAt: new Date(
    now.getTime() + 300000
  ).toISOString(),
  frameworks: MATRIX_SIX_FRAMEWORKS,
  legalCertification: false
};

const handoff = signIospaceHandoff(
  payload,
  issuer,
  keys.privateKey
);

describe("IOSPACE cryptographic continuity", () => {
  it("accepts authentic signed evidence", () => {
    expect(verifyIospaceHandoff(
      handoff, issuer, keys.publicKey, now
    )).toBe(true);
  });

  it("rejects altered identity", () => {
    expect(verifyIospaceHandoff({
      ...handoff,
      payload: {
        ...payload,
        humanIpr: "IPR-987654321ABC"
      }
    }, issuer, keys.publicKey, now)).toBe(false);
  });

  it("rejects an untrusted key", () => {
    expect(verifyIospaceHandoff(
      handoff, issuer, other.publicKey, now
    )).toBe(false);
  });

  it("rejects an untrusted issuer", () => {
    expect(verifyIospaceHandoff(
      handoff, "OTHER", keys.publicKey, now
    )).toBe(false);
  });

  it("rejects expiration", () => {
    expect(verifyIospaceHandoff(
      handoff,
      issuer,
      keys.publicKey,
      new Date(now.getTime() + 300000)
    )).toBe(false);
  });

  it("rejects future issuance", () => {
    expect(verifyIospaceHandoff(
      handoff,
      issuer,
      keys.publicKey,
      new Date(now.getTime() - 1)
    )).toBe(false);
  });

  it("rejects removed frameworks", () => {
    expect(verifyIospaceHandoff({
      ...handoff,
      payload: {
        ...payload,
        frameworks: ["IOSPACE"]
      }
    }, issuer, keys.publicKey, now)).toBe(false);
  });

  it("rejects altered certificate binding", () => {
    expect(verifyIospaceHandoff({
      ...handoff,
      payload: {
        ...payload,
        certificate05Sha256: "c".repeat(64)
      }
    }, issuer, keys.publicKey, now)).toBe(false);
  });

  it("rejects invalid audience", () => {
    expect(verifyIospaceHandoff({
      ...handoff,
      payload: {
        ...payload,
        audience: "OTHER"
      }
    }, issuer, keys.publicKey, now)).toBe(false);
  });

  it("rejects altered signature", () => {
    expect(verifyIospaceHandoff({
      ...handoff,
      signature: "A".repeat(86)
    }, issuer, keys.publicKey, now)).toBe(false);
  });

  it("rejects excessive validity", () => {
    expect(() => signIospaceHandoff({
      ...payload,
      expiresAt: new Date(
        now.getTime() + 600000
      ).toISOString()
    }, issuer, keys.privateKey)).toThrow();
  });

  it("rejects malformed evidence", () => {
    expect(verifyIospaceHandoff(
      {}, issuer, keys.publicKey, now
    )).toBe(false);
  });
});
