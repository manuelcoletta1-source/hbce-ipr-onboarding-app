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
  query: vi.fn()
}));

vi.mock("server-only", () => ({}));

vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn(() => ({
    query: mocks.query
  }))
}));

import {
  POST
} from "../app/api/internal/iospace/authority/route";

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

const bridgeSecret =
  randomBytes(32).toString("hex");

const digest = (v: string) =>
  createHash("sha256")
    .update(v).digest("hex");

const requestBody = {
  humanIpr: "IPR-LAB000000000085",
  handoffId: "LAB-HANDOFF",
  consumptionId: "LAB-CONSUMPTION",
  certificate05Id: "LAB-CERT-05",
  certificate06Id: "LAB-CERT-06",
  handoffSha256: digest("lab-handoff")
};

function request(secret?: string) {
  const headers = new Headers({
    "Content-Type": "application/json"
  });

  if (secret !== undefined) {
    headers.set("x-hbce-iospace-secret", secret);
  }

  return new NextRequest(
    "http://localhost/api/internal/iospace/authority",
    {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody)
    }
  );
}

describe("IOSPACE authority key separation", () => {
  beforeEach(() => {
    mocks.query.mockReset();

    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("HBCE_GATE01_PREVIEW", "1");

    const url =
      "postgresql://test:test@lab.invalid/neondb";

    vi.stubEnv("DATABASE_URL", url);

    vi.stubEnv(
      "HBCE_GATE01_LAB_DATABASE_URL", url
    );

    vi.stubEnv(
      "HBCE_IOSPACE_BRIDGE_SECRET",
      bridgeSecret
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_PUBLIC_KEY",
      publicPem
    );

    vi.stubEnv(
      "HBCE_LAB_ISSUER_SPKI_SHA256",
      publicPin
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

    // Verification must not require a signing key.

    vi.stubEnv("HBCE_GATE01_SIGNING_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("K01 denies absent bridge authentication", async () => {
    const r = await POST(request());

    expect(r.status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("K02 denies incorrect bridge authentication", async () => {
    const r = await POST(request("invalid"));

    expect(r.status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("K03 preserves the production boundary", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    const r = await POST(
      request(bridgeSecret)
    );

    expect(r.status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("K04 requires pinned public trust", async () => {
    vi.stubEnv(
      "HBCE_LAB_ISSUER_SPKI_SHA256",
      digest("wrong-key")
    );

    const r = await POST(
      request(bridgeSecret)
    );

    expect(r.status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("K05 denies absent persistent authority", async () => {
    mocks.query.mockResolvedValue([]);

    const r = await POST(
      request(bridgeSecret)
    );

    expect(r.status).toBe(403);

    expect((await r.json()).status)
      .toBe("IOSPACE_AUTHORITY_DENIED");
  });

  it("K06 denies ambiguous persistent authority", async () => {
    mocks.query.mockResolvedValue([{}, {}]);

    const r = await POST(
      request(bridgeSecret)
    );

    expect(r.status).toBe(403);
  });

  it("K07 reads lab authority without signing material", async () => {
    mocks.query.mockResolvedValue([{
      human_ipr: requestBody.humanIpr,
      handoff_id: requestBody.handoffId,
      consumption_id: requestBody.consumptionId,
      certificate05_id: requestBody.certificate05Id,
      certificate06_id: requestBody.certificate06Id,
      payload_sha256: requestBody.handoffSha256,
      certificate05_sha256: digest("lab-cert05")
    }]);

    const r = await POST(
      request(bridgeSecret)
    );

    const body = await r.json();

    expect(r.status).toBe(200);

    expect(body.status)
      .toBe("IOSPACE_AUTHORITY_VERIFIED");

    expect(body.authority_verified).toBe(true);
    expect(body.runtime_activation).toBe(false);
    expect(body.legalCertification).toBe(false);

    expect(r.headers.get("set-cookie")).toBeNull();

    expect(r.headers.get("cache-control"))
      .toBe("no-store");

    expect(mocks.query).toHaveBeenCalledOnce();

    expect(mocks.query.mock.calls[0]?.[1])
      .toEqual([
        requestBody.humanIpr,
        requestBody.handoffId,
        requestBody.consumptionId,
        requestBody.certificate05Id,
        requestBody.certificate06Id,
        requestBody.handoffSha256,
        "HBCE-V4-PREVIEW-ISSUER-01"
      ]);
  });

  it("K08 fails closed when persistence is unavailable", async () => {
    mocks.query.mockRejectedValue(
      new Error("LAB_DATABASE_UNAVAILABLE")
    );

    const r = await POST(
      request(bridgeSecret)
    );

    const body = await r.json();

    expect(r.status).toBe(503);

    expect(body.status)
      .toBe("IOSPACE_AUTHORITY_UNAVAILABLE");

    expect(body.runtime_activation).toBe(false);
    expect(body.authority_verified).toBeUndefined();
  });
});
