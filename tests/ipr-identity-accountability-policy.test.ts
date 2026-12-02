import { describe, expect, it } from "vitest";

import {
  IPR_ACCOUNTABILITY_POLICY,
  hasVerifiedIdentityAssurance,
  evaluateCandidateIdentityBoundary
} from "@/lib/ipr-identity-accountability-policy";

const candidate = {
  emailVerified: true,
  phoneVerified: true,
  identityAssurance: "IDENTITY_VERIFIED",
  declarationAccepted: true,
  policyId: "HBCE-IPR-POL-001",
  policyVersion: "0.1"
};

describe("IPR accountability candidate", () => {
  it("does not replace identity verification", () => {
    expect(
      IPR_ACCOUNTABILITY_POLICY
        .declarationReplacesVerification
    ).toBe(false);
  });

  it.each([
    "UNVERIFIED",
    "CONTACT_VERIFIED",
    "IDENTITY_DECLARED",
    "DOCUMENT_REVIEWED",
    "verified",
    true,
    null,
    undefined
  ])("rejects insufficient assurance %j", (value) => {
    expect(
      hasVerifiedIdentityAssurance(value)
    ).toBe(false);
  });

  it("recognizes the exact verified state label", () => {
    expect(
      hasVerifiedIdentityAssurance("IDENTITY_VERIFIED")
    ).toBe(true);
  });

  it("does not confuse declaration with verification", () => {
    const result = evaluateCandidateIdentityBoundary({
      ...candidate,
      identityAssurance: "IDENTITY_DECLARED"
    });

    expect(result.declarationPresent).toBe(true);
    expect(result.identityVerified).toBe(false);
  });

  it("requires both contact factors", () => {
    const result = evaluateCandidateIdentityBoundary({
      ...candidate,
      phoneVerified: false
    });

    expect(result.contactVerified).toBe(false);
    expect(result.identityVerified).toBe(false);
  });

  it("rejects truthy contact values", () => {
    const result = evaluateCandidateIdentityBoundary({
      ...candidate,
      emailVerified: "true"
    });

    expect(result.contactVerified).toBe(false);
  });

  it("requires the exact policy version", () => {
    const result = evaluateCandidateIdentityBoundary({
      ...candidate,
      policyVersion: "0.0"
    });

    expect(result.declarationPresent).toBe(false);
  });

  it("requires explicit declaration acceptance", () => {
    const result = evaluateCandidateIdentityBoundary({
      ...candidate,
      declarationAccepted: "true"
    });

    expect(result.declarationPresent).toBe(false);
  });

  it("never authorizes from candidate input", () => {
    const result = evaluateCandidateIdentityBoundary(candidate);

    expect(result.sourceProofVerified).toBe(false);
    expect(result.declarationSignatureVerified).toBe(false);
    expect(result.identityGatePassed).toBe(false);
    expect(result.authorityGatePassed).toBe(false);
    expect(result.executionGatePassed).toBe(false);
    expect(result.iprIssuanceAuthorized).toBe(false);
    expect(result.runtimeAuthorization).toBe(false);
    expect(result.legalCertification).toBe(false);
  });

  it.each([null, undefined, [], "invalid", 42])(
    "fails closed on malformed input %j",
    (value) => {
      const result =
        evaluateCandidateIdentityBoundary(value);

      expect(result.contactVerified).toBe(false);
      expect(result.identityVerified).toBe(false);
      expect(result.runtimeAuthorization).toBe(false);
    }
  );
});


describe("Candidate assurance is not source proof", () => {
  it("never reports effective identity verification", () => {
    const result =
      evaluateCandidateIdentityBoundary(candidate);

    expect(result.claimedIdentityVerified).toBe(true);
    expect(result.identityVerified).toBe(false);
    expect(result.sourceProofVerified).toBe(false);
    expect(result.iprIssuanceAuthorized).toBe(false);
    expect(result.runtimeAuthorization).toBe(false);
  });
});
