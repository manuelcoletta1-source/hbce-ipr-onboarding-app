import { NextRequest } from "next/server";

import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn()
}));

vi.mock(
  "@/lib/server/neon-onboarding-session-repository",
  () => ({
    createNeonOnboardingSessionRepository:
      () => ({})
  })
);

vi.mock(
  "@/lib/server/neon-onboarding-session-lifecycle-commands",
  () => ({
    createNeonOnboardingSessionLifecycleCommands:
      () => ({})
  })
);

vi.mock(
  "@/lib/server/onboarding-session-runtime",
  () => ({
    OnboardingSessionRuntimeOrchestrator:
      class {}
  })
);

vi.mock(
  "@/lib/server/onboarding-next-http-trust-adapter",
  () => ({
    OnboardingNextHttpTrustAdapter:
      class {
        authorize = mocks.authorize;
      },

    OnboardingNextHttpTrustAdapterError:
      class extends Error {
        constructor(
          readonly httpStatus: number,
          message: string
        ) {
          super(message);
        }
      }
  })
);

import {
  OnboardingNextHttpTrustAdapterError
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  POST
} from "../app/api/onboarding/identity-intake/route";

const fixture = {
  first_name: "Mario",
  last_name: "Esempio",
  date_of_birth: "1990-01-01",
  nationality: "IT",
  residence_country: "IT",
  document_type: "CIE",
  document_issuer_country: "IT"
};

function request(
  body = JSON.stringify(fixture),
  headers: Record<string, string> = {}
) {
  return new NextRequest(
    "http://localhost/api/onboarding/identity-intake",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body
    }
  );
}

async function assertBoundary(
  response: Response,
  status: number,
  valid = false
) {
  expect(response.status).toBe(status);

  expect(
    response.headers.get("cache-control")
  ).toBe("no-store");

  const data = await response.json();

  expect(data.declaration_format_valid).toBe(valid);

  for (const key of [
    "identity_verified",
    "source_proof_verified",
    "persistence_confirmed",
    "identity_gate_passed",
    "authority_gate_passed",
    "execution_gate_passed",
    "ipr_issuance_authorized",
    "runtime_authorization",
    "legal_certification"
  ]) {
    expect(data[key]).toBe(false);
  }

  expect(data.identity_assurance)
    .toBe("UNVERIFIED");

  expect(data.joker_c2_access)
    .toBe("DENIED");

  expect(JSON.stringify(data))
    .not.toContain("Mario");

  expect(JSON.stringify(data))
    .not.toContain("1990-01-01");
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.authorize.mockResolvedValue({
    sessionId: "session-001",
    onboardingId: "onboarding-001",
    subjectId: "subject-001",
    issuedState: "CONTACT_VERIFIED"
  });
});

describe("Authenticated identity intake", () => {
  it("validates format without persistence or authority", async () => {
    const req = request();

    await assertBoundary(
      await POST(req),
      200,
      true
    );

    expect(mocks.authorize)
      .toHaveBeenCalledExactlyOnceWith({
        request: req,
        requestPolicy: "STATE_CHANGING",
        requiredState: "CONTACT_VERIFIED"
      });
  });

  it.each([401, 403] as const)(
    "rejects session trust failure %s",
    async (status) => {
      mocks.authorize.mockRejectedValue(
        new OnboardingNextHttpTrustAdapterError(
          status,
          "private diagnostic"
        )
      );

      await assertBoundary(
        await POST(request()),
        status
      );
    }
  );

  it("rejects STARTED authority", async () => {
    mocks.authorize.mockResolvedValue({
      issuedState: "STARTED"
    });

    await assertBoundary(
      await POST(request()),
      403
    );
  });

  it("rejects unavailable authority", async () => {
    mocks.authorize.mockRejectedValue(
      new Error("private diagnostic")
    );

    await assertBoundary(
      await POST(request()),
      503
    );
  });

  it("rejects duplicate identity fields", async () => {
    await assertBoundary(
      await POST(request(
        '{"first_name":"Mario","first_name":"Altro"}'
      )),
      400
    );
  });

  it("rejects forged authority fields", async () => {
    await assertBoundary(
      await POST(request(JSON.stringify({
        ...fixture,
        identity_verified: "true"
      }))),
      400
    );
  });

  it("rejects invalid declared identity", async () => {
    await assertBoundary(
      await POST(request(JSON.stringify({
        ...fixture,
        document_issuer_country: "FR"
      }))),
      422
    );
  });

  it("rejects unsupported content type", async () => {
    await assertBoundary(
      await POST(request("test", {
        "Content-Type": "text/plain"
      })),
      415
    );
  });

  it("rejects unsupported encoding", async () => {
    await assertBoundary(
      await POST(request(
        JSON.stringify(fixture),
        { "Content-Encoding": "gzip" }
      )),
      415
    );
  });

  it("rejects oversized declared body", async () => {
    await assertBoundary(
      await POST(request(
        JSON.stringify(fixture),
        { "Content-Length": "8193" }
      )),
      413
    );
  });

  it("rejects oversized actual body", async () => {
    await assertBoundary(
      await POST(request("x".repeat(8193))),
      413
    );
  });

  it("rejects inconsistent content length", async () => {
    await assertBoundary(
      await POST(request(
        JSON.stringify(fixture),
        { "Content-Length": "1" }
      )),
      400
    );
  });

  it("rejects malformed JSON", async () => {
    await assertBoundary(
      await POST(request('{"a":')),
      400
    );
  });
});

describe("Identity intake HTTP stream boundary", () => {
  function streamRequest(
    stream: ReadableStream<Uint8Array>
  ): NextRequest {
    return {
      body: stream,
      headers: new Headers({
        "Content-Type": "application/json"
      })
    } as unknown as NextRequest;
  }

  it("cancels a stalled body after the deadline", async () => {
    vi.useFakeTimers();

    const cancel = vi.fn();

    try {
      const stream =
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('{"first_name":')
            );
          },
          cancel
        });

      const pending = POST(
        streamRequest(stream)
      );

      await vi.advanceTimersByTimeAsync(0);

      expect(cancel).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(4999);

      expect(cancel).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);

      const response = await pending;

      await assertBoundary(response, 408);

      expect(cancel).toHaveBeenCalledTimes(1);
      expect(stream.locked).toBe(false);

    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects malformed UTF-8", async () => {
    const stream =
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new Uint8Array([0xc3, 0x28])
          );
          controller.close();
        }
      });

    await assertBoundary(
      await POST(streamRequest(stream)),
      400
    );

    expect(stream.locked).toBe(false);
  });

  it("cancels oversized streamed input", async () => {
    const cancel = vi.fn();

    const stream =
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new Uint8Array(4096)
          );

          controller.enqueue(
            new Uint8Array(4097)
          );
        },
        cancel
      });

    await assertBoundary(
      await POST(streamRequest(stream)),
      413
    );

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stream.locked).toBe(false);
  });

  it("accepts a complete chunked declaration", async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify(fixture)
    );

    const stream =
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            bytes.slice(0, 20)
          );

          controller.enqueue(
            bytes.slice(20)
          );

          controller.close();
        }
      });

    await assertBoundary(
      await POST(streamRequest(stream)),
      200,
      true
    );

    expect(stream.locked).toBe(false);
  });

  it("rejects a failed input stream", async () => {
    const stream =
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(
            new Error("synthetic stream failure")
          );
        }
      });

    await assertBoundary(
      await POST(streamRequest(stream)),
      503
    );

    expect(stream.locked).toBe(false);
  });

  it("rejects missing body", async () => {
    const req = {
      body: null,
      headers: new Headers({
        "Content-Type": "application/json"
      })
    } as unknown as NextRequest;

    await assertBoundary(
      await POST(req),
      413
    );
  });

  it("does not read body without authority", async () => {
    mocks.authorize.mockRejectedValue(
      new OnboardingNextHttpTrustAdapterError(
        401,
        "synthetic unauthorized"
      )
    );

    const getReader = vi.fn();

    const req = {
      body: { getReader },
      headers: new Headers({
        "Content-Type": "application/json"
      })
    } as unknown as NextRequest;

    await assertBoundary(
      await POST(req),
      401
    );

    expect(getReader).not.toHaveBeenCalled();
  });
});
