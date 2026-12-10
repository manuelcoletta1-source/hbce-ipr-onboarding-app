import {describe, expect, it} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";

import Home from "../app/page";
import Access from "../app/access/joker-c2/page";

import {
  CORE_SHADOW_QUALIFICATION as core
} from "../lib/core-shadow-qualification";

import {
  IPR_6GATE_CONTRACT as ipr
} from "../lib/ipr-6gate-contract";

describe("IPR Shared Core shadow binding", () => {
  it("binds the Core qualification report", () => {
    expect(core.core_commit).toMatch(/^[a-f0-9]{40}$/);
    expect(core.report_digest.value).toMatch(/^[a-f0-9]{64}$/);
    expect(core.tests).toEqual({
      total: 94,
      passed: 94,
      failed: 0,
      skipped: 0
    });
  });

  it("shows Core evidence on existing IPR pages", () => {
    for (const Page of [Home, Access]) {
      const html = renderToStaticMarkup(
        createElement(Page)
      );

      expect(html).toContain("94/94");
      expect(html).toContain("SHADOW LAB");
      expect(html).toContain("RUNTIME NON COLLEGATO");
      expect(html).toContain(core.core_commit);
    }
  });

  it("preserves the six-gate security boundary", () => {
    expect(ipr.videoRequired).toBe(false);
    expect(ipr.certificateCount).toBe(6);
    expect(ipr.independentIdentityVerificationRequired)
      .toBe(true);
    expect(ipr.humanAuthorizationRequired).toBe(true);
    expect(ipr.releaseAuthorized).toBe(false);
  });

  it("never converts lab qualification into authority", () => {
    expect(core.operational_trust_established).toBe(false);
    expect(core.operational_metrology_qualified).toBe(false);
    expect(core.runtime_connected).toBe(false);
    expect(core.identity_verified).toBe(false);
    expect(core.release_authorized).toBe(false);
    expect(core.release).toBe("HOLD");
    expect(core.opc).toBe("NOT_ISSUED");
  });
});
