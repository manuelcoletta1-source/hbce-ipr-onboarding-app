import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import { NextRequest } from "next/server";

import {
  readCanonicalOnboardingStatus,
  type CanonicalStatusDependencies
} from "../lib/server/ipr-canonical-onboarding-status";

import {
  OnboardingNextHttpTrustAdapterError
} from "../lib/server/onboarding-next-http-trust-adapter";

import {
  ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
  type OnboardingCanonicalSubjectState
} from "../lib/onboarding-canonical-subject-state";

const authority = {
  subjectId: "sub_status_synthetic",
  onboardingId: "onb_status_synthetic",
  sessionId: "session_status_synthetic",
  issuedState: "CONTACT_VERIFIED"
};

function laboratory() {
  const request = new NextRequest(
    "https://hbce.invalid/api/onboarding/status"
  );

  const state: OnboardingCanonicalSubjectState = {
    version: ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,

    ipr: null,
    iprCard: null,
    operationalCertificate: null,
    latestPhase: null,

    revocationState: "clear",
    revision: 3,

    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  };

  const dependencies = {
    trust: {
      authorize:
        vi.fn().mockResolvedValue(authority)
    },

    canonical: {
      getByOnboardingId:
        vi.fn().mockResolvedValue(state)
    }
  } satisfies CanonicalStatusDependencies;

  return {
    request,
    state,
    dependencies
  };
}

describe("Trusted canonical onboarding status", () => {

  it("returns minimized server-owned state", async () => {
    const lab = laboratory();

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    expect(response.status).toBe(200);

    expect(
      response.headers.get("cache-control")
    ).toBe("private, no-store");

    expect(await response.json()).toEqual({
      ok: true,
      status: "success",
      data: {
        source: "CANONICAL_SERVER_STATE",
        revision: 3,
        contact_session_state:
          "CONTACT_VERIFIED",
        existing_identity_reconciliation_required:
          false,
        identity_verification_established:
          false,
        credential_issuance_authorized:
          false,
        runtime_access_authorized:
          false,
        decision: "HOLD"
      },
      error: null
    });

    expect(
      lab.dependencies.canonical.getByOnboardingId
    ).toHaveBeenCalledWith(
      authority.onboardingId
    );
  });

  it("does not return private identifiers", async () => {
    const lab = laboratory();

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    const body = await response.text();

    expect(body).not.toContain(authority.subjectId);
    expect(body).not.toContain(authority.onboardingId);
    expect(body).not.toContain(authority.sessionId);
  });

  it("distinguishes a started session", async () => {
    const lab = laboratory();

    lab.dependencies.trust.authorize
      .mockResolvedValue({
        ...authority,
        issuedState: "STARTED"
      });

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body.data.contact_session_state)
      .toBe("STARTED");

    expect(body.data.runtime_access_authorized)
      .toBe(false);
  });

  for (const status of [401, 403, 503] as const) {
    it(`preserves trust failure ${status}`, async () => {
      const lab = laboratory();

      lab.dependencies.trust.authorize
        .mockRejectedValue(
          new OnboardingNextHttpTrustAdapterError(
            status,
            "synthetic internal detail"
          )
        );

      const response =
        await readCanonicalOnboardingStatus(
          lab.request,
          lab.dependencies,
          "SAFE_READ"
        );

      expect(response.status).toBe(status);

      expect(await response.text())
        .not.toContain("synthetic internal detail");

      expect(
        lab.dependencies.canonical.getByOnboardingId
      ).not.toHaveBeenCalled();
    });
  }

  for (const change of [
    { subjectId: "other_synthetic_subject" },
    { onboardingId: "other_synthetic_onboarding" },
    { revision: -1 },
    { version: "UNSUPPORTED" }
  ]) {
    it(`rejects invalid canonical state ${JSON.stringify(change)}`, async () => {
      const lab = laboratory();

      lab.dependencies.canonical.getByOnboardingId
        .mockResolvedValue({
          ...lab.state,
          ...change
        });

      const response =
        await readCanonicalOnboardingStatus(
          lab.request,
          lab.dependencies,
          "SAFE_READ"
        );

      expect(response.status).toBe(503);
    });
  }

  for (const revocationState of [
    "revoked",
    "suspended",
    "expired",
    "under_review",
    null
  ]) {
    it(`blocks non-clear state ${revocationState}`, async () => {
      const lab = laboratory();

      lab.dependencies.canonical.getByOnboardingId
        .mockResolvedValue({
          ...lab.state,
          revocationState
        });

      const response =
        await readCanonicalOnboardingStatus(
          lab.request,
          lab.dependencies,
          "SAFE_READ"
        );

      expect(response.status).toBe(403);
    });
  }

  it("handles absent canonical state", async () => {
    const lab = laboratory();

    lab.dependencies.canonical.getByOnboardingId
      .mockResolvedValue(null);

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    expect(response.status).toBe(503);
  });

  it("sanitizes persistence failure", async () => {
    const lab = laboratory();

    lab.dependencies.canonical.getByOnboardingId
      .mockRejectedValue(
        new Error("synthetic database error")
      );

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    expect(response.status).toBe(503);

    expect(await response.text())
      .not.toContain("synthetic database error");
  });

  it("marks existing legacy state for reconciliation", async () => {
    const lab = laboratory();

    lab.dependencies.canonical.getByOnboardingId
      .mockResolvedValue({
        ...lab.state,
        ipr: {
          iprId: "existing_synthetic_ipr"
        }
      });

    const response =
      await readCanonicalOnboardingStatus(
        lab.request,
        lab.dependencies,
        "SAFE_READ"
      );

    const body = await response.json();

    expect(
      body.data.existing_identity_reconciliation_required
    ).toBe(true);

    expect(body.data.decision).toBe("HOLD");
    expect(body.data.runtime_access_authorized)
      .toBe(false);
  });

  it("preserves the POST origin-policy boundary", async () => {
    const lab = laboratory();

    await readCanonicalOnboardingStatus(
      lab.request,
      lab.dependencies,
      "STATE_CHANGING"
    );

    expect(
      lab.dependencies.trust.authorize
    ).toHaveBeenCalledWith({
      request: lab.request,
      requestPolicy: "STATE_CHANGING",
      requiredState: "STARTED"
    });
  });
});
