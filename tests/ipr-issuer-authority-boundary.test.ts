import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach
} from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn(() => ({}))
}));

import { createHash, generateKeyPairSync } from "node:crypto";

import {
  getGateIssuer,
  getLabGateVerifier
} from "../lib/server/ipr-6gate-predecessor";

const keys = generateKeyPairSync("ed25519");

const pem = keys.privateKey.export({
  type: "pkcs8",
  format: "pem"
}).toString();

const publicPem = keys.publicKey.export({
  type: "spki",
  format: "pem"
}).toString();

const publicPin = createHash("sha256")
  .update(keys.publicKey.export({
    type: "spki",
    format: "der"
  }))
  .digest("hex");

describe("HBCE Issuer Authority Boundary", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(
      new Date("2026-12-10T18:00:00.000Z")
    );

    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("HBCE_GATE01_PREVIEW", "1");

    vi.stubEnv(
      "HBCE_LAB_ISSUER_PUBLIC_KEY", publicPem
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_SPKI_SHA256", publicPin
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_STATUS", "ACTIVE"
    );


    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://test:test@lab.invalid/neondb"
    );

    vi.stubEnv(
      "HBCE_GATE01_LAB_DATABASE_URL",
      "postgresql://test:test@lab.invalid/neondb"
    );

    vi.stubEnv(
      "HBCE_GATE01_SIGNING_KEY", pem
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_FROM",
      "2026-12-01T00:00:00.000Z"
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_UNTIL",
      "2027-01-01T00:00:00.000Z"
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("resolves the authorized synthetic lab issuer", () => {
    const issuer = getGateIssuer();

    expect(issuer.keyId).toBe(
      "HBCE-V4-PREVIEW-ISSUER-01"
    );

    expect(
      issuer.publicKey.asymmetricKeyType
    ).toBe("ed25519");
  });

  it("denies laboratory credentials in production", () => {
    vi.stubEnv("VERCEL_ENV", "production");

    expect(() => getGateIssuer())
      .toThrow("ISSUER_NOT_AUTHORIZED");
  });

  it("denies disabled laboratory authority", () => {
    vi.stubEnv("HBCE_GATE01_PREVIEW", "0");

    expect(() => getGateIssuer())
      .toThrow("ISSUER_NOT_AUTHORIZED");
  });

  it("denies a different database", () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://test:test@other.invalid/neondb"
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_NOT_AUTHORIZED");
  });

  it("denies absent signing material", () => {
    vi.stubEnv("HBCE_GATE01_SIGNING_KEY", "");

    expect(() => getGateIssuer())
      .toThrow("ISSUER_NOT_AUTHORIZED");
  });

  it("denies missing validity evidence", () => {
    vi.stubEnv("HBCE_LAB_ISSUER_VALID_FROM", "");

    expect(() => getGateIssuer())
      .toThrow("ISSUER_VALIDITY_REQUIRED");
  });

  it("denies expired issuer authority", () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_UNTIL",
      "2026-12-09T00:00:00.000Z"
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_VALIDITY_DENIED");
  });

  it("denies a not yet valid issuer", () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_FROM",
      "2026-12-11T00:00:00.000Z"
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_VALIDITY_DENIED");
  });

  it("denies invalid validity dates", () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_UNTIL",
      "INVALID"
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_VALIDITY_DENIED");
  });

  it("denies a key outside the approved profile", () => {
    const foreign = generateKeyPairSync("ec", {
      namedCurve: "prime256v1"
    });

    vi.stubEnv(
      "HBCE_GATE01_SIGNING_KEY",
      foreign.privateKey.export({
        type: "pkcs8",
        format: "pem"
      }).toString()
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_KEY_INVALID");
  });

  it("verifies trust without private signing material", () => {
    vi.stubEnv("HBCE_GATE01_SIGNING_KEY", "");

    const verifier = getLabGateVerifier();

    expect(verifier.fingerprint).toBe(publicPin);
    expect(verifier).not.toHaveProperty("privateKey");
  });

  it("denies missing independent public trust", () => {
    vi.stubEnv("HBCE_LAB_ISSUER_PUBLIC_KEY", "");

    expect(() => getLabGateVerifier())
      .toThrow("ISSUER_PUBLIC_TRUST_REQUIRED");
  });

  it("denies a modified public trust fingerprint", () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_SPKI_SHA256", "0".repeat(64)
    );

    expect(() => getLabGateVerifier())
      .toThrow("ISSUER_TRUST_PIN_MISMATCH");
  });

  it("denies revoked issuer status", () => {
    vi.stubEnv("HBCE_LAB_ISSUER_STATUS", "REVOKED");

    expect(() => getLabGateVerifier())
      .toThrow("ISSUER_STATUS_DENIED");
  });

  it("denies private material as public trust", () => {
    vi.stubEnv("HBCE_LAB_ISSUER_PUBLIC_KEY", pem);

    expect(() => getLabGateVerifier())
      .toThrow("ISSUER_PUBLIC_TRUST_REQUIRED");
  });

  it("denies signing keys outside pinned trust", () => {
    const foreign = generateKeyPairSync("ed25519");

    vi.stubEnv(
      "HBCE_GATE01_SIGNING_KEY",
      foreign.privateKey.export({
        type: "pkcs8",
        format: "pem"
      }).toString()
    );

    expect(() => getGateIssuer())
      .toThrow("ISSUER_SIGNING_KEY_MISMATCH");
  });

  it("denies lab verifier in production", () => {
    vi.stubEnv("VERCEL_ENV", "production");

    expect(() => getLabGateVerifier())
      .toThrow("ISSUER_NOT_AUTHORIZED");
  });
});
