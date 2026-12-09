import {
  describe,
  expect,
  it,
  vi,
  beforeEach
} from "vitest";

import { NextRequest } from "next/server";

import {
  createNeonOnboardingSessionRepository,
  type OnboardingSessionTrustState
} from "../lib/server/neon-onboarding-session-repository";

import {
  createNeonOnboardingSessionLifecycleCommands
} from "../lib/server/neon-onboarding-session-lifecycle-commands";

import {
  ONBOARDING_SESSION_COOKIE_NAME
} from "../lib/server/onboarding-session-cookie";

import {
  sha256OnboardingSessionToken
} from "../lib/server/onboarding-session-token";

import {
  GET
} from "../app/api/onboarding/v4/contact-status/route";

vi.mock(
  "@/lib/server/neon-onboarding-session-repository",
  async (original) => ({
    ...await original<typeof import(
      "../lib/server/neon-onboarding-session-repository"
    )>(),
    createNeonOnboardingSessionRepository: vi.fn()
  })
);

vi.mock(
  "@/lib/server/neon-onboarding-session-lifecycle-commands",
  async (original) => ({
    ...await original<typeof import(
      "../lib/server/neon-onboarding-session-lifecycle-commands"
    )>(),
    createNeonOnboardingSessionLifecycleCommands: vi.fn()
  })
);

import {
  readIprV4ContactEvidence
} from "../lib/server/ipr-v4-contact-evidence";

vi.mock(
  "@/lib/server/ipr-v4-contact-evidence",
  () => ({
    readIprV4ContactEvidence: vi.fn()
  })
);

const token =
  Buffer.alloc(32, 19).toString("base64url");

const repository = {
  createStartedSession: vi.fn(),
  getByTokenSha256: vi.fn(),
  getBySessionId: vi.fn()
};

const lifecycle = {
  recordActivity: vi.fn(),
  revokeSession: vi.fn(),
  expireSession: vi.fn()
};

function state(
  issuedState: "STARTED" | "CONTACT_VERIFIED" =
    "CONTACT_VERIFIED"
): OnboardingSessionTrustState {
  const now = Date.now();

  return {
    session: {
      sessionId: "session_synthetic_001",
      onboardingId: "onb_synthetic_001",
      subjectId: "sub_synthetic_001",
      tokenSha256:
        sha256OnboardingSessionToken(token),
      issuedState,
      issuedAt:
        new Date(now - 60000).toISOString(),
      absoluteExpiresAt:
        new Date(now + 3600000).toISOString(),
      rotatedFromSessionId:
        issuedState === "CONTACT_VERIFIED"
          ? "session_synthetic_previous"
          : null,
      createdAt:
        new Date(now - 60000).toISOString()
    },
    emailVerified: false,
    phoneVerified: false,
    contactVerified:
      issuedState === "CONTACT_VERIFIED",
    rotated: false,
    revoked: false,
    expiredEvent: false,
    lastActivityAt:
      new Date(now - 1000).toISOString()
  };
}

function request(
  cookie = true,
  query = ""
) {
  const headers = new Headers();

  if (cookie) {
    headers.set(
      "cookie",
      `${ONBOARDING_SESSION_COOKIE_NAME}=${token}`
    );
  }

  return new NextRequest(
    "https://example.invalid/api/onboarding/v4/contact-status"
      + query,
    { headers }
  );
}

beforeEach(() => {
  vi.resetAllMocks();

  vi.mocked(readIprV4ContactEvidence)
    .mockResolvedValue({
      emailEventHash: "a".repeat(64),
      phoneEventHash: "b".repeat(64),
      contactEventHash: "c".repeat(64),
      rotationEventHash: "d".repeat(64),
      genesisEventHash: "e".repeat(64)
    });


  vi.mocked(createNeonOnboardingSessionRepository)
    .mockReturnValue(repository);

  vi.mocked(createNeonOnboardingSessionLifecycleCommands)
    .mockReturnValue(lifecycle);

  repository.getByTokenSha256
    .mockResolvedValue(state());

  lifecycle.recordActivity.mockResolvedValue({
    status: "SKIPPED_THROTTLE",
    event: null
  });
});

describe("IPR V4 canonical contact status", () => {
  it("reports authenticated contact status only", async () => {
    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.contact_status)
      .toBe("CONTACT_VERIFIED");

    expect(body.civil_identity_verified)
      .toBe(false);

    expect(body.certificate_issued).toBe(false);
    expect(body.runtime_access_authorized).toBe(false);
    expect(body.profile_activated).toBe(false);
    expect(body.decision).toBe("HOLD");
  });

  it("uses a server-side token digest", async () => {
    await GET(request());

    expect(repository.getByTokenSha256)
      .toHaveBeenCalledWith(
        sha256OnboardingSessionToken(token)
      );
  });

  it("never returns session identifiers or token", async () => {
    const response = await GET(request());
    const body = await response.text();

    expect(body).not.toContain(token);
    expect(body).not.toContain("session_synthetic_001");
    expect(body).not.toContain("sub_synthetic_001");
    expect(body).not.toContain("onb_synthetic_001");
  });

  it("prevents caching", async () => {
    const response = await GET(request());

    expect(response.headers.get("Cache-Control"))
      .toContain("no-store");
  });

  it("rejects an absent session", async () => {
    const response = await GET(request(false));

    expect(response.status).toBe(401);
    expect(repository.getByTokenSha256)
      .not.toHaveBeenCalled();
  });

  it("rejects STARTED authority", async () => {
    repository.getByTokenSha256
      .mockResolvedValue(state("STARTED"));

    const response = await GET(request());

    expect(response.status).toBe(403);
  });

  it("does not accept client verification claims", async () => {
    repository.getByTokenSha256
      .mockResolvedValue(state("STARTED"));

    const response = await GET(
      request(true, "?contact_verified=true")
    );

    expect(response.status).toBe(403);
  });

  it("rejects a revoked session", async () => {
    repository.getByTokenSha256
      .mockResolvedValue({
        ...state(),
        revoked: true
      });

    const response = await GET(request());

    expect(response.status).toBe(401);
  });

  it("rejects a rotated session", async () => {
    repository.getByTokenSha256
      .mockResolvedValue({
        ...state(),
        rotated: true
      });

    const response = await GET(request());

    expect(response.status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const s = state();

    repository.getByTokenSha256
      .mockResolvedValue({
        ...s,
        session: {
          ...s.session,
          absoluteExpiresAt:
            new Date(Date.now() - 1000).toISOString()
        }
      });

    const response = await GET(request());

    expect(response.status).toBe(401);
  });

  it("fails closed on unavailable persistence", async () => {
    repository.getByTokenSha256
      .mockRejectedValue(new Error("synthetic failure"));

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.decision).toBe("HOLD");
    expect(body.runtime_access_authorized).toBe(false);
  });

  it("fails closed on activity recording failure", async () => {
    lifecycle.recordActivity
      .mockRejectedValue(new Error("synthetic failure"));

    const response = await GET(request());

    expect(response.status).toBe(503);
  });
});


describe("IPR V4 evidence boundary", () => {
  it("denies confirmation when persistent evidence is absent", async () => {
    vi.mocked(readIprV4ContactEvidence)
      .mockResolvedValue(null);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.contact_status)
      .toBe("NOT_ESTABLISHED");

    expect(body.certificate_issued).toBe(false);
    expect(body.runtime_access_authorized).toBe(false);
  });

  it("denies confirmation on evidence dependency failure", async () => {
    vi.mocked(readIprV4ContactEvidence)
      .mockRejectedValue(new Error("synthetic outage"));

    const response = await GET(request());

    expect(response.status).toBe(503);
  });

  it("does not disclose private event references", async () => {
    const response = await GET(request());
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).not.toContain("a".repeat(64));
    expect(body).not.toContain("b".repeat(64));
    expect(body).not.toContain("c".repeat(64));
    expect(body).not.toContain("d".repeat(64));
    expect(body).not.toContain("e".repeat(64));
  });
});

describe("IPR V4 server workflow projection", () => {
  it("returns six gates after verified session evidence", async () => {
    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.workflow.gates)
      .toHaveLength(6);

    expect(body.workflow.gates[0].status)
      .toBe("CONTACT_CONFIRMED");

    expect(body.workflow.gates[5].status)
      .toBe("DENIED");

    expect(
      body.workflow.runtime_access_authorized
    ).toBe(false);
  });

  it("does not confirm contact without a session", async () => {
    const response = await GET(request(false));
    const body = await response.json();

    expect(response.status).toBe(401);

    expect(body.workflow.gates[0].status)
      .toBe("NOT_ESTABLISHED");

    expect(
      body.workflow.runtime_access_authorized
    ).toBe(false);
  });
});
