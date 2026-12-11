import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const route = readFileSync(
  "app/api/onboarding/gate-01/route.ts", "utf8"
);

const engine = readFileSync(
  "lib/server/ipr-gate01-neon.ts", "utf8"
);

describe("Gate 01 production integration", () => {
  it("uses the configured production authority", () => {
    expect(route).toContain(
      "resolveProductionGate01Authority();"
    );
    expect(engine).toContain(
      "? resolveProductionGate01Authority()"
    );
  });

  it("preserves fail closed", () => {
    expect(route).toContain("PRODUCTION_GATE01_HOLD");
    expect(route).toContain("PREVIEW_DISABLED");
  });

  it("preserves verified contact authority", () => {
    expect(route).toContain(
      'requiredState: "CONTACT_VERIFIED"'
    );
    expect(route).toContain(
      'requestPolicy: "STATE_CHANGING"'
    );
  });

  it("uses separate production custody", () => {
    expect(engine).toContain(
      "production?.custodyKeyHex"
    );
    expect(engine).toContain(
      "production?.custodyKeyId"
    );
  });

  it("preserves atomic persistence", () => {
    expect(engine).toContain("sql.transaction");
    expect(engine).toContain("ATOMIC_LOCK_SESSION_SQL");
    expect(engine).toContain("ATOMIC_LOCK_ONBOARDING_SQL");
  });

  it("does not grant identity or runtime authority", () => {
    expect(route).toContain("identity_verified: false");
    expect(route).toContain("ipr_issuance_authorized: false");
    expect(route).toContain('joker_c2_access: "DENIED"');
  });
});
