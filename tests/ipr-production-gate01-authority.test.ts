import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createHash,
  generateKeyPairSync
} from "node:crypto";

import {
  isV4CertificateChainEnabled,
  resolveProductionGateTrust,
  resolveProductionGate01Authority
} from "../lib/server/ipr-production-gate01-authority";

const now = Date.parse("2026-12-11T12:00:00.000Z");
const pair = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");

const pin = createHash("sha256").update(
  pair.publicKey.export({
    type: "spki",
    format: "der"
  })
).digest("hex");

const env: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  VERCEL_ENV: "production",
  HBCE_V4_PRODUCTION_GATE01_ENABLED: "1",
  HBCE_APP_ORIGIN:
    "https://hbce-ipr-onboarding-app.vercel.app",
  DATABASE_URL:
    "postgresql://test:test@db.example.test/neondb?sslmode=require",
  HBCE_V4_PRODUCTION_DB_HOST: "db.example.test",
  HBCE_V4_PRODUCTION_DB_NAME: "neondb",
  HBCE_V4_PRODUCTION_ISSUER_KEY_ID:
    "HBCE-V4-PRODUCTION-ISSUER-01",
  HBCE_V4_PRODUCTION_CUSTODY_KEY_ID:
    "HBCE-V4-PRODUCTION-CUSTODY-01",
  HBCE_V4_PRODUCTION_CUSTODY_KEY: "ab".repeat(32),
  HBCE_V4_PRODUCTION_ISSUER_STATUS: "ACTIVE",
  HBCE_V4_PRODUCTION_ISSUER_VALID_FROM:
    "2026-12-10T00:00:00.000Z",
  HBCE_V4_PRODUCTION_ISSUER_VALID_UNTIL:
    "2026-12-12T00:00:00.000Z",
  HBCE_V4_PRODUCTION_ISSUER_SPKI_SHA256: pin,
  HBCE_V4_PRODUCTION_ISSUER_PUBLIC_KEY:
    pair.publicKey.export({
      type: "spki", format: "pem"
    }).toString(),
  HBCE_V4_PRODUCTION_SIGNING_KEY:
    pair.privateKey.export({
      type: "pkcs8", format: "pem"
    }).toString()
};

describe("Production Gate 01 authority", () => {
  it("resolves the configured production authority", () => {
    const result =
      resolveProductionGate01Authority(env, now);

    expect(result.environment).toBe("PRODUCTION");
    expect(result.fingerprint).toBe(pin);
  });

  it.each([
    { HBCE_V4_PRODUCTION_GATE01_ENABLED: undefined },
    { VERCEL_ENV: "preview" },
    { HBCE_GATE01_PREVIEW: "1" },
    { HBCE_APP_ORIGIN: "https://preview.example.test" },
    { HBCE_V4_PRODUCTION_DB_HOST: "other.example.test" },
    { HBCE_V4_PRODUCTION_DB_NAME: "other" },
    { HBCE_GATE01_LAB_DATABASE_URL: env.DATABASE_URL },
    { HBCE_V4_PRODUCTION_ISSUER_STATUS: "REVOKED" },
    { HBCE_V4_PRODUCTION_ISSUER_SPKI_SHA256: "00".repeat(32) },
    { HBCE_LAB_ISSUER_SPKI_SHA256: pin },
    { HBCE_V4_PRODUCTION_ISSUER_VALID_UNTIL:
      "2026-12-11T00:00:00.000Z" },
    { HBCE_V4_PRODUCTION_CUSTODY_KEY: undefined },
    { HBCE_GATE01_CUSTODY_KEY:
      env.HBCE_V4_PRODUCTION_CUSTODY_KEY },
    { HBCE_V4_PRODUCTION_SIGNING_KEY:
      other.privateKey.export({
        type: "pkcs8", format: "pem"
      }).toString() }
  ])("rejects invalid authority %#", overrides => {
    expect(() => resolveProductionGate01Authority(
      { ...env, ...overrides }, now
    )).toThrow(
      "PRODUCTION_GATE01_AUTHORITY_UNAVAILABLE"
    );
  });
});

describe("Production shared chain", () => {
  it("verifies trust without private signing material", () => {
    const publicOnly = {
      ...env,
      HBCE_V4_PRODUCTION_SIGNING_KEY: undefined,
      HBCE_V4_PRODUCTION_CUSTODY_KEY: undefined
    };

    const trust = resolveProductionGateTrust(
      publicOnly, now
    );

    expect(trust.environment).toBe("PRODUCTION");
    expect(trust.fingerprint).toBe(pin);
    expect(trust).not.toHaveProperty("privateKey");
    expect(trust).not.toHaveProperty("custodyKeyHex");

    expect(() => resolveProductionGate01Authority(
      publicOnly, now
    )).toThrow();
  });

  it("keeps the production chain disabled by default", () => {
    expect(
      isV4CertificateChainEnabled(env)
    ).toBe(false);
  });

  it("requires both explicit production flags", () => {
    const configured = {
      ...env,
      HBCE_V4_PRODUCTION_CHAIN_ENABLED: "1"
    };

    expect(
      isV4CertificateChainEnabled(configured)
    ).toBe(true);

    expect(isV4CertificateChainEnabled({
      ...configured,
      HBCE_V4_PRODUCTION_GATE01_ENABLED: undefined
    })).toBe(false);

    expect(isV4CertificateChainEnabled({
      ...configured,
      HBCE_GATE01_PREVIEW: "1"
    })).toBe(false);
  });
});
