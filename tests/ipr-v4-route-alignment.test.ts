import {
  describe, it, expect, vi
} from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn()
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect
}));

import {
  IPR_6GATE_CONTRACT,
  IPR_6GATE_DEFINITIONS
} from "../lib/ipr-6gate-contract";

import FiscalLegacy
  from "../app/onboarding/phase-2/page";

import DocumentLegacy
  from "../app/onboarding/phase-3/page";

import IdentityLegacy
  from "../app/onboarding/identity/page";

import IdentificationLegacy
  from "../app/onboarding/identification/page";

describe("IPR V4 customer route alignment", () => {
  it("uses the six current gate routes", () => {
    expect(
      IPR_6GATE_DEFINITIONS.map(g => g.route)
    ).toEqual([
      "/onboarding/phase-1",
      "/onboarding/fiscal",
      "/onboarding/documents",
      "/onboarding/photo-video",
      "/onboarding/phase-5",
      "/onboarding/gate-06"
    ]);
  });

  it("redirects legacy fiscal route", () => {
    FiscalLegacy();

    expect(mocks.redirect)
      .toHaveBeenLastCalledWith(
        "/onboarding/fiscal"
      );
  });

  it("redirects legacy document route", () => {
    DocumentLegacy();

    expect(mocks.redirect)
      .toHaveBeenLastCalledWith(
        "/onboarding/documents"
      );
  });

  it("retires outdated identity entry pages", () => {
    for (const Page of [
      IdentityLegacy,
      IdentificationLegacy
    ]) {
      Page();

      expect(mocks.redirect)
        .toHaveBeenLastCalledWith(
          "/onboarding/start"
        );
    }
  });

  it("preserves identity and release boundaries", () => {
    expect(IPR_6GATE_CONTRACT.videoRequired)
      .toBe(false);

    expect(
      IPR_6GATE_CONTRACT
        .independentIdentityVerificationRequired
    ).toBe(true);

    expect(
      IPR_6GATE_CONTRACT.humanAuthorizationRequired
    ).toBe(true);

    expect(IPR_6GATE_CONTRACT.releaseAuthorized)
      .toBe(false);

    expect(IPR_6GATE_CONTRACT.runtimeActivation)
      .toBe(false);
  });
});
