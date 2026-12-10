import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(
  "lib/server/ipr-6gate-predecessor.ts",
  "utf8"
);

describe("HBCE chain integration source boundary", () => {
  it("uses the complete chain verifier", () => {
    expect(source).toContain(
      "if (!verifyTrustedGateChain("
    );
  });

  it("requires the complete historical prefix", () => {
    expect(source).toContain(
      "rows.length !== expectedGate"
    );
  });

  it("orders the canonical chain", () => {
    expect(source).toContain(
      "ORDER BY c.gate_number"
    );
  });

  it("preserves subject and onboarding binding", () => {
    expect(source).toContain(
      "c.onboarding_id = $1"
    );
    expect(source).toContain(
      "c.subject_id = $2"
    );
  });

  it("preserves revocation and time checks", () => {
    expect(source).toContain(
      "o.revocation_state = 'clear'"
    );
    expect(source).toContain(
      "c.issued_at <= statement_timestamp()"
    );
  });

  it("requires explicit issuer validity", () => {
    expect(source).toContain(
      "ISSUER_VALIDITY_REQUIRED"
    );
  });

  it("preserves production isolation", () => {
    expect(source).toContain(
      'process.env.VERCEL_ENV === "production"'
    );
    expect(source).toContain(
      'environment: "LAB"'
    );
  });
});
