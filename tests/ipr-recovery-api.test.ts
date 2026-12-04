import { NextRequest } from "next/server";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn()
}));

vi.mock(
  "@/lib/server/ipr-recovery-execution",
  () => ({
    executeAuthorizedRecovery: mocks.execute
  })
);

import {
  POST
} from "../app/api/onboarding/reconcile/route";

const origin = "https://lab.example";
const token = Buffer.alloc(32, 7)
  .toString("base64url");

const challenge = Buffer.alloc(32, 8)
  .toString("base64url");

const input = {
  authorization: { synthetic: true },
  challenge
};

function request(
  body: unknown = input,
  requestOrigin = origin,
  contentType = "application/json"
) {
  return new NextRequest(
    origin + "/api/onboarding/reconcile",
    {
      method: "POST",
      headers: {
        origin: requestOrigin,
        "content-type": contentType
      },
      body: JSON.stringify(body)
    }
  );
}

beforeEach(() => {
  vi.resetAllMocks();

  vi.stubEnv("HBCE_GATE01_PREVIEW", "1");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("HBCE_APP_ORIGIN", origin);

  mocks.execute.mockResolvedValue({
    rawToken: token,
    sessionId: "session_SYNTHETIC",
    consumptionId: "consumption_SYNTHETIC",
    expiresAt: new Date(
      Date.now() + 600000
    ).toISOString(),
    issuedState: "STARTED"
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Recovery API", () => {

  it("denies production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies disabled preview", async () => {
    vi.stubEnv("HBCE_GATE01_PREVIEW", "0");

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies foreign origin", async () => {
    const response = await POST(
      request(input, "https://foreign.example")
    );

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies unsupported content type", async () => {
    const response = await POST(
      request(input, origin, "text/plain")
    );

    expect(response.status).toBe(415);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies oversized request", async () => {
    const response = await POST(
      request({
        ...input,
        oversized: "x".repeat(17000)
      })
    );

    expect(response.status).toBe(413);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies additional authority fields", async () => {
    const response = await POST(
      request({
        ...input,
        subjectId: "UNTRUSTED"
      })
    );

    expect(response.status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies malformed challenge", async () => {
    const response = await POST(
      request({
        ...input,
        challenge: "invalid"
      })
    );

    expect(response.status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("denies rejected recovery without token", async () => {
    mocks.execute.mockRejectedValueOnce(
      new Error("RECOVERY_SIGNATURE_DENIED")
    );

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie"))
      .toBeNull();

    expect(await response.json()).toEqual({
      ok: false,
      error: "RECOVERY_DENIED"
    });
  });

  it("denies expired recovery", async () => {
    mocks.execute.mockResolvedValueOnce({
      rawToken: token,
      expiresAt: new Date(
        Date.now() - 1000
      ).toISOString()
    });

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie"))
      .toBeNull();
  });

  it("issues protected cookie after success", async () => {
    const response = await POST(request());

    expect(response.status).toBe(201);

    expect(mocks.execute).toHaveBeenCalledWith(
      input.authorization,
      challenge
    );

    const cookie =
      response.headers.get("set-cookie") ?? "";

    expect(cookie).toContain(
      "__Host-hbce-onboarding-session="
    );

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie.toLowerCase())
      .toContain("samesite=strict");

    expect(response.headers.get("cache-control"))
      .toBe("no-store");

    const body = await response.text();

    expect(body).not.toContain(token);

    expect(JSON.parse(body)).toMatchObject({
      ok: true,
      data: {
        status: "RECOVERY_STARTED",
        issued_state: "STARTED",
        email_verification_required: true,
        phone_verification_required: true
      }
    });
  });
});
