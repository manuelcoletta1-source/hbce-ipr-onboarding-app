import { describe, expect, it } from "vitest";

import {
  IPR_6GATE_CONTRACT,
  IPR_6GATE_DEFINITIONS,
  getNextIpr6Gate
} from "../lib/ipr-6gate-contract";

describe("HBCE IPR 6GATE contract", () => {
  it("defines exactly six gates", () => {
    expect(IPR_6GATE_DEFINITIONS).toHaveLength(6);
  });

  it("uses the candidate v4 protocol", () => {
    expect(IPR_6GATE_CONTRACT.protocol)
      .toBe("HBCE-IPR-RELEASE-v4");
  });

  it("starts from gate one", () => {
    expect(getNextIpr6Gate([])).toBe(1);
  });

  it("preserves sequential progression", () => {
    expect(getNextIpr6Gate([1, 2])).toBe(3);
  });

  it("connects photo custody to certification", () => {
    expect(getNextIpr6Gate([1, 2, 3, 4])).toBe(5);
  });

  it("connects certification to access", () => {
    expect(getNextIpr6Gate([1, 2, 3, 4, 5])).toBe(6);
  });

  it("rejects skipped gates", () => {
    expect(getNextIpr6Gate([1, 3])).toBeNull();
  });

  it("rejects duplicated gates", () => {
    expect(getNextIpr6Gate([1, 1])).toBeNull();
  });

  it("rejects malformed state", () => {
    expect(getNextIpr6Gate(null)).toBeNull();
  });

  it("terminates after gate six", () => {
    expect(getNextIpr6Gate([1, 2, 3, 4, 5, 6]))
      .toBeNull();
  });

  it("does not require video or face matching", () => {
    expect(IPR_6GATE_CONTRACT.videoRequired)
      .toBe(false);
    expect(IPR_6GATE_CONTRACT.automatedFaceMatchRequired)
      .toBe(false);
  });

  it("preserves independent identity verification", () => {
    expect(IPR_6GATE_CONTRACT.independentIdentityVerificationRequired)
      .toBe(true);
  });

  it("preserves human issuance authority", () => {
    expect(IPR_6GATE_CONTRACT.humanAuthorizationRequired)
      .toBe(true);
  });

  it("does not authorize release or runtime", () => {
    expect(IPR_6GATE_CONTRACT.releaseAuthorized)
      .toBe(false);
    expect(IPR_6GATE_CONTRACT.runtimeActivation)
      .toBe(false);
  });
});
