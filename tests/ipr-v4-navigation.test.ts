import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error("REDIRECT:" + url);
  }
}));

import Home from "../app/page";
import Continue from "../app/onboarding/page";
import LegacyPhase1 from "../app/onboarding/phase-1/page";

describe("IPR V4 navigation", () => {
  it("uses the canonical continuation page", () => {
    expect(() => Continue()).toThrow(
      "REDIRECT:/onboarding/v4"
    );
  });

  it("retires the legacy phase one entry", () => {
    expect(() => LegacyPhase1()).toThrow(
      "REDIRECT:/onboarding/v4"
    );
  });

  it("presents the candidate without issuing authority", () => {
    const html = renderToStaticMarkup(
      createElement(Home)
    );

    expect(html).toContain("IPR PERSONAL V4");
    expect(html).toContain("MATRIX-SIX");
    expect(html).toContain("HOLD");
    expect(html).toContain("/onboarding/start?profile=v4");
    expect(html).not.toContain("/onboarding/photo-video");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<form");
  });
});
