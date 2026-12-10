import {
  describe, it, expect,
  vi, beforeEach, afterEach
} from "vitest";

import {
  createHash,
  generateKeyPairSync,
  randomBytes
} from "node:crypto";

import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  query: vi.fn<
    (
      sql: string,
      parameters: unknown[]
    ) => Promise<Record<string, unknown>[]>
  >()
}));

vi.mock("server-only", () => ({}));

vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn(() => ({
    query: mocks.query
  }))
}));

import {
  POST
} from "../app/api/internal/iospace/consume/route";

import {
  IOSPACE_PROTOCOL,
  IOSPACE_POLICY,
  MATRIX_SIX_FRAMEWORKS,
  type IprIospacePayload
} from "../lib/ipr-iospace-contract";

import {
  signIospaceHandoff
} from "../lib/ipr-iospace-crypto";

const keys = generateKeyPairSync("ed25519");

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

const secret = randomBytes(32).toString("hex");

const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");

function fixture(expired = false) {
  const now = Date.now();

  const payload: IprIospacePayload = {
    protocol: IOSPACE_PROTOCOL,
    handoffId: "LAB-HANDOFF-086",
    humanIpr: "IPR-LAB000000000086",
    subjectId: "LAB-SUBJECT-086",
    onboardingId: "LAB-ONBOARDING-086",
    certificate05Id: "LAB-CERT-05",
    certificate05Sha256: digest("lab-cert05"),
    certificate06Id: "LAB-CERT-06",
    certificate06Sha256: digest("lab-cert06"),
    runtimeIpr: IOSPACE_POLICY.runtimeIpr,
    audience: IOSPACE_POLICY.audience,
    scope: IOSPACE_POLICY.scope,
    issuedAt: new Date(
      now - (expired ? 240000 : 1000)
    ).toISOString(),
    expiresAt: new Date(
      now + (expired ? -1000 : 240000)
    ).toISOString(),
    frameworks: MATRIX_SIX_FRAMEWORKS,
    legalCertification: false
  };

  return signIospaceHandoff(
    payload,
    "HBCE-V4-PREVIEW-ISSUER-01",
    keys.privateKey
  );
}

function request(
  body: unknown,
  bridgeSecret?: string
) {
  const headers = new Headers({
    "Content-Type": "application/json"
  });

  if (bridgeSecret !== undefined) {
    headers.set(
      "x-hbce-iospace-secret",
      bridgeSecret
    );
  }

  return new NextRequest(
    "http://localhost/api/internal/iospace/consume",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    }
  );
}

describe("IOSPACE consumption boundary", () => {

  beforeEach(() => {
    mocks.query.mockReset();

    const url =
      "postgresql://test:test@lab.invalid/neondb";

    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("HBCE_GATE01_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", url);

    vi.stubEnv(
      "HBCE_GATE01_LAB_DATABASE_URL", url
    );

    vi.stubEnv(
      "HBCE_IOSPACE_BRIDGE_SECRET", secret
    );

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
      "HBCE_LAB_ISSUER_VALID_FROM",
      new Date(Date.now() - 600000)
        .toISOString()
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_VALID_UNTIL",
      new Date(Date.now() + 600000)
        .toISOString()
    );

    vi.stubEnv("HBCE_GATE01_SIGNING_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("C01 denies unauthenticated bridge", async () => {
    for (const supplied of [
      undefined, "invalid"
    ]) {
      const r = await POST(
        request(fixture(), supplied)
      );

      expect(r.status).toBe(403);
      expect(mocks.query)
        .not.toHaveBeenCalled();
    }
  });

  it("C02 preserves production HOLD", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    const r = await POST(
      request(fixture(), secret)
    );

    expect(r.status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("C03 requires pinned public trust", async () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_SPKI_SHA256",
      digest("wrong-key")
    );

    const r = await POST(
      request(fixture(), secret)
    );

    expect(r.status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("C04 rejects expired or invalid signatures", async () => {
    const modified = fixture();

    modified.payload.certificate06Id =
      "LAB-OTHER-CERT";

    for (const h of [fixture(true), modified]) {
      const r = await POST(request(h, secret));

      expect(r.status).toBe(403);
      expect(mocks.query)
        .not.toHaveBeenCalled();
    }
  });

  it("C05 denies absent consumption result", async () => {
    mocks.query.mockResolvedValue([]);

    const r = await POST(
      request(fixture(), secret)
    );

    expect(r.status).toBe(409);
  });

  it("C06 rejects inconsistent database response", async () => {
    mocks.query.mockResolvedValue([{
      handoff_id: "LAB-UNEXPECTED",
      consumption_id: "LAB-UNEXPECTED"
    }]);

    const r = await POST(
      request(fixture(), secret)
    );

    expect(r.status).toBe(503);

    expect((await r.json()).status)
      .toBe("IOSPACE_CONSUMPTION_UNCONFIRMED");
  });

  it("C07 verifies simulated result without private key", async () => {
    mocks.query.mockImplementation(
      async (_sql, params) => [{
        handoff_id: params[0],
        consumption_id: params[1]
      }]
    );

    const r = await POST(
      request(fixture(), secret)
    );

    const body = await r.json();

    expect(r.status).toBe(200);
    expect(body.status).toBe("IOSPACE_CONSUMED");
    expect(body.runtime_activation).toBe(false);
    expect(body.legalCertification).toBe(false);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("C08 fails closed on database failure", async () => {
    mocks.query.mockRejectedValue(
      new Error("LAB_DATABASE_UNAVAILABLE")
    );

    const r = await POST(
      request(fixture(), secret)
    );

    expect(r.status).toBe(503);
    expect((await r.json()).runtime_activation)
      .toBe(false);
  });
});
