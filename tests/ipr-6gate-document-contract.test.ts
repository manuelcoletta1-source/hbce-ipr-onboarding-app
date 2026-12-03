import { describe, expect, it } from "vitest";
import {
  evaluateDocumentEvidenceKinds as evaluate
} from "../lib/ipr-6gate-document-contract";

describe("HBCE document evidence contract", () => {
  it("accepts fiscal front and back", () => {
    expect(evaluate(2, [
      "FISCAL_FRONT", "FISCAL_BACK"
    ]).evidenceKindsValid).toBe(true);
  });

  it("accepts CIE front and back", () => {
    expect(evaluate(3, [
      "CIE_FRONT", "CIE_BACK"
    ]).evidenceKindsValid).toBe(true);
  });

  it("rejects incomplete fiscal evidence", () => {
    expect(evaluate(2, [
      "FISCAL_FRONT"
    ]).evidenceKindsValid).toBe(false);
  });

  it("rejects incomplete CIE evidence", () => {
    expect(evaluate(3, [
      "CIE_BACK"
    ]).evidenceKindsValid).toBe(false);
  });

  it("rejects duplicated evidence", () => {
    expect(evaluate(2, [
      "FISCAL_FRONT", "FISCAL_FRONT"
    ]).evidenceKindsValid).toBe(false);
  });

  it("rejects mixed document types", () => {
    expect(evaluate(3, [
      "CIE_FRONT", "FISCAL_BACK"
    ]).evidenceKindsValid).toBe(false);
  });

  it("rejects unsupported gates", () => {
    expect(evaluate(4, [
      "CIE_FRONT", "CIE_BACK"
    ]).evidenceKindsValid).toBe(false);
  });

  it("rejects malformed evidence", () => {
    expect(evaluate(2, null)
      .evidenceKindsValid).toBe(false);
  });

  it("does not claim persistent custody", () => {
    expect(evaluate(3, [
      "CIE_FRONT", "CIE_BACK"
    ]).custodyConfirmed).toBe(false);
  });

  it("does not grant authority", () => {
    const result = evaluate(3, [
      "CIE_FRONT", "CIE_BACK"
    ]);

    expect(result.identityVerified).toBe(false);
    expect(result.sourceProofVerified).toBe(false);
    expect(result.gatePassed).toBe(false);
    expect(result.issuanceAuthorized).toBe(false);
    expect(result.runtimeAuthorized).toBe(false);
  });
});
