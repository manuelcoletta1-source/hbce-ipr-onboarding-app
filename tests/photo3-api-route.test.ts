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
  authorize: vi.fn(),
  getActive: vi.fn(),
  readForm: vi.fn(),
  parseForm: vi.fn(),
  acquire: vi.fn()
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
          readonly httpStatus: number
        ) {
          super("SESSION_DENIED");
        }
      }
  })
);

vi.mock(
  "@/lib/server/neon-photo3-status-repository",
  () => ({
    createNeonPhoto3StatusRepository:
      () => ({
        getActive: mocks.getActive
      })
  })
);

vi.mock(
  "@/lib/server/photo3-http-body",
  () => ({
    readPhoto3Form: mocks.readForm
  })
);

vi.mock(
  "@/lib/server/photo3-multipart",
  () => ({
    parsePhoto3Form: mocks.parseForm,
    PHOTO3_MAX_REQUEST_BYTES: 3211264
  })
);

vi.mock(
  "@/lib/server/photo3-persistent-custody",
  () => ({
    acquirePersistentPhoto3: mocks.acquire
  })
);

vi.mock(
  "@/lib/server/neon-photo3-acquisition-repository",
  () => ({
    createNeonPhoto3AcquisitionRepository:
      () => ({})
  })
);

vi.mock(
  "@/lib/server/neon-photo3-upload-intent-repository",
  () => ({
    createNeonPhoto3UploadIntentRepository:
      () => ({})
  })
);

vi.mock(
  "@/lib/server/neon-private-artifact-repository",
  () => ({
    createNeonPrivateArtifactMetadataRepository:
      () => ({})
  })
);

vi.mock(
  "@/lib/server/private-blob-artifact-store",
  () => ({
    createPrivateBlobArtifactStore:
      () => ({})
  })
);

import {
  GET,
  POST
} from "../app/api/onboarding/photo-video/route";

import {
  OnboardingNextHttpTrustAdapterError
} from "../lib/server/onboarding-next-http-trust-adapter";

const authority = {
  subjectId: "LAB-SUBJECT",
  onboardingId: "LAB-ONBOARDING"
};

const complete = {
  acquisitionId: "LAB-ACQUISITION",
  status: "COMPLETE",
  intentCount: 3,
  linkedCount: 3,
  verificationStatus:
    "MANUAL_REVIEW_REQUIRED",
  livenessVerified: false,
  jokerC2AccessStatus: "denied"
};

function request(method: "GET" | "POST") {
  return new NextRequest(
    "https://lab.example/api/onboarding/photo-video",
    { method }
  );
}

beforeEach(() => {
  vi.resetAllMocks();

  vi.stubEnv(
    "HBCE_PHOTO3_CUSTODY_ENABLED",
    "true"
  );

  mocks.authorize.mockResolvedValue(
    authority
  );

  mocks.getActive.mockResolvedValue(null);

  mocks.readForm.mockResolvedValue(
    new FormData()
  );

  mocks.parseForm.mockResolvedValue({});

  mocks.acquire.mockResolvedValue({
    acquisitionId: complete.acquisitionId
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("PHOTO3 HTTP integration", () => {
  it("returns authenticated initial status", async () => {
    const response = await GET(request("GET"));

    expect(response.status).toBe(200);

    expect(await response.json()).toMatchObject({
      ok: true,
      data: {
        custody_status: "NOT_STARTED",
        submission_allowed: true,
        video_required: false,
        liveness_verified: false,
        joker_c2_access_status: "denied"
      }
    });

    expect(mocks.authorize)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          requestPolicy: "SAFE_READ",
          requiredState: "CONTACT_VERIFIED"
        })
      );

    expect(
      response.headers.get("Cache-Control")
    ).toBe("no-store");
  });

  it("rejects unauthorized status requests", async () => {
    mocks.authorize.mockRejectedValueOnce(
      new OnboardingNextHttpTrustAdapterError(
        401,
        "SESSION_DENIED"
      )
    );

    const response = await GET(request("GET"));

    expect(response.status).toBe(401);

    expect(mocks.getActive)
      .not.toHaveBeenCalled();
  });

  it("rejects unauthorized uploads before reading evidence", async () => {
    mocks.authorize.mockRejectedValueOnce(
      new OnboardingNextHttpTrustAdapterError(
        403,
        "SESSION_DENIED"
      )
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(403);

    expect(mocks.readForm)
      .not.toHaveBeenCalled();

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it("blocks uploads when custody is disabled", async () => {
    vi.stubEnv(
      "HBCE_PHOTO3_CUSTODY_ENABLED",
      "false"
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(503);

    expect(mocks.readForm)
      .not.toHaveBeenCalled();

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it.each([
    "STAGING",
    "COMPLETE",
    "RECONCILIATION_REQUIRED"
  ])("blocks duplicate acquisition in %s", async status => {
    mocks.getActive.mockResolvedValueOnce({
      ...complete,
      status
    });

    const response = await POST(request("POST"));

    expect(response.status).toBe(409);

    expect(mocks.readForm)
      .not.toHaveBeenCalled();

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it("fails closed when persistent status is unavailable", async () => {
    mocks.getActive.mockRejectedValueOnce(
      new Error("DATABASE_UNAVAILABLE")
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(503);

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it("rejects oversized requests", async () => {
    mocks.readForm.mockRejectedValueOnce(
      new Error("PHOTO3_REQUEST_TOO_LARGE")
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(413);

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it("rejects invalid photographic evidence", async () => {
    mocks.parseForm.mockRejectedValueOnce(
      new Error("INVALID_IMAGE")
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(400);

    expect(mocks.acquire)
      .not.toHaveBeenCalled();
  });

  it("returns 201 only after persistent confirmation", async () => {
    mocks.getActive
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(complete);

    const response = await POST(request("POST"));

    expect(response.status).toBe(201);

    expect(await response.json()).toMatchObject({
      ok: true,
      data: {
        acquisition_id: complete.acquisitionId,
        custody_status: "COMPLETE",
        evidence_persisted: true,
        liveness_verified: false,
        joker_c2_access_status: "denied"
      }
    });

    expect(mocks.authorize)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          requestPolicy: "STATE_CHANGING",
          requiredState: "CONTACT_VERIFIED"
        })
      );

    expect(mocks.acquire)
      .toHaveBeenCalledTimes(1);

    expect(mocks.getActive)
      .toHaveBeenCalledTimes(2);
  });

  it("rejects unconfirmed completion", async () => {
    mocks.getActive
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    const response = await POST(request("POST"));

    expect(response.status).toBe(503);

    expect(await response.json()).toMatchObject({
      ok: false,
      data: {
        evidence_persisted: null,
        liveness_verified: false
      },
      error: {
        code: "PHOTO3_COMPLETION_UNCONFIRMED"
      }
    });
  });

  it("rejects completion of another acquisition", async () => {
    mocks.getActive
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...complete,
        acquisitionId: "OTHER-ACQUISITION"
      });

    const response = await POST(request("POST"));

    expect(response.status).toBe(503);
  });

  it("preserves uncertainty without automatic retry", async () => {
    mocks.acquire.mockRejectedValueOnce(
      new Error("CUSTODY_UNCERTAIN")
    );

    const response = await POST(request("POST"));

    expect(response.status).toBe(503);

    expect(await response.json()).toMatchObject({
      data: {
        evidence_persisted: null,
        liveness_verified: false,
        joker_c2_access_status: "denied"
      }
    });

    expect(mocks.acquire)
      .toHaveBeenCalledTimes(1);
  });

  it("does not expose internal storage references", async () => {
    mocks.getActive.mockResolvedValueOnce({
      ...complete,
      blobReference: "PRIVATE-BLOB",
      sha256: "PRIVATE-DIGEST"
    });

    const response = await GET(request("GET"));

    const body = await response.text();

    expect(body).not.toContain("PRIVATE-BLOB");
    expect(body).not.toContain("PRIVATE-DIGEST");
  });
});
