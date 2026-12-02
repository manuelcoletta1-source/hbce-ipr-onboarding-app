import { NextRequest } from "next/server";

import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  repository: vi.fn(),
  lifecycle: vi.fn()
}));

vi.mock(
  "@/lib/server/neon-onboarding-session-repository",
  () => ({
    createNeonOnboardingSessionRepository:
      mocks.repository
  })
);

vi.mock(
  "@/lib/server/neon-onboarding-session-lifecycle-commands",
  () => ({
    createNeonOnboardingSessionLifecycleCommands:
      mocks.lifecycle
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
  () => {
    class MockError extends Error {
      constructor(
        readonly httpStatus: number,
        message: string
      ) {
        super(message);
      }
    }

    return {
      OnboardingNextHttpTrustAdapter:
        class {
          authorize = mocks.authorize;
        },

      OnboardingNextHttpTrustAdapterError:
        MockError
    };
  }
);

import {
  OnboardingNextHttpTrustAdapterError
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  GET
} from "../app/api/onboarding/contact-status/route";

const authority = {
  sessionId: "session-001",
  onboardingId: "onboarding-001",
  subjectId: "subject-001",
  issuedState: "CONTACT_VERIFIED"
};

function request(query = "") {
  return new NextRequest(
    "http://localhost/api/onboarding/contact-status" +
      query
  );
}

async function assertBoundary(
  response: Response,
  status: number,
  verified: boolean
) {
  expect(response.status).toBe(status);

  expect(
    response.headers.get("cache-control")
  ).toBe("no-store");

  expect(await response.json()).toEqual({
    contact_verified: verified,
    identity_verified: false,
    ipr_issuance_authorized: false,
    joker_c2_access: "DENIED"
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.repository.mockReturnValue({});
  mocks.lifecycle.mockReturnValue({});
  mocks.authorize.mockResolvedValue(authority);
});

describe("CIRCUIT-001 contact status boundary", () => {
  it("accepts canonical contact authority only", async () => {
    const req = request();

    await assertBoundary(
      await GET(req),
      200,
      true
    );

    expect(mocks.authorize)
      .toHaveBeenCalledExactlyOnceWith({
        request: req,
        requestPolicy: "SAFE_READ",
        requiredState: "CONTACT_VERIFIED"
      });
  });

  it("never promotes contact verification to identity", async () => {
    await assertBoundary(
      await GET(request(
        "?identity_verified=true&ipr_issuance_authorized=true"
      )),
      200,
      true
    );
  });

  it.each([
    "STARTED",
    "IDENTITY_VERIFIED",
    "APPROVED",
    "REVOKED",
    "EXPIRED",
    "contact_verified",
    "",
    true,
    null,
    undefined
  ])("rejects unexpected authority state %s", async (state) => {
    mocks.authorize.mockResolvedValue({
      ...authority,
      issuedState: state
    });

    await assertBoundary(
      await GET(request()),
      403,
      false
    );
  });

  it.each([401, 403, 503] as const)(
    "preserves fail-closed trust failure %s",
    async (status) => {
      mocks.authorize.mockRejectedValue(
        new OnboardingNextHttpTrustAdapterError(
          status,
          "private diagnostic"
        )
      );

      await assertBoundary(
        await GET(request()),
        status,
        false
      );
    }
  );

  it("rejects forged client verification", async () => {
    mocks.authorize.mockRejectedValue(
      new OnboardingNextHttpTrustAdapterError(
        401,
        "missing trusted session"
      )
    );

    await assertBoundary(
      await GET(request(
        "?contact_verified=true&issuedState=CONTACT_VERIFIED"
      )),
      401,
      false
    );
  });

  it("fails closed on unavailable authority", async () => {
    mocks.authorize.mockRejectedValue(
      new Error("private dependency diagnostic")
    );

    await assertBoundary(
      await GET(request()),
      503,
      false
    );
  });

  it.each([null, undefined])(
    "fails closed on absent authority %s",
    async (value) => {
      mocks.authorize.mockResolvedValue(value);

      await assertBoundary(
        await GET(request()),
        503,
        false
      );
    }
  );

  it("fails closed on repository initialization failure", async () => {
    mocks.repository.mockImplementation(() => {
      throw new Error("private database diagnostic");
    });

    await assertBoundary(
      await GET(request()),
      503,
      false
    );

    expect(mocks.authorize)
      .not.toHaveBeenCalled();
  });

  it("fails closed on lifecycle initialization failure", async () => {
    mocks.lifecycle.mockImplementation(() => {
      throw new Error("private lifecycle diagnostic");
    });

    await assertBoundary(
      await GET(request()),
      503,
      false
    );

    expect(mocks.authorize)
      .not.toHaveBeenCalled();
  });
});
