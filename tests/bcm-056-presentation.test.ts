import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import Home from "../app/page";
import Access from "../app/access/joker-c2/page";

import {
  IPR_6GATE_CONTRACT
} from "../lib/ipr-6gate-contract";

describe("BCM 056 candidate presentation", () => {
  it("uses the six-gate customer entry", () => {
    const html = renderToStaticMarkup(
      createElement(Home)
    );

    expect(html).toContain("IPR PERSONAL V4");
    expect(html).toContain("METAEXCHANGE");
    expect(html).toContain("Nessun video");
    expect(html).toContain("HOLD");
    expect(html).toContain("/onboarding/start");
    expect(html).not.toContain("<input");
  });

  it("preserves the access release boundary", () => {
    const html = renderToStaticMarkup(
      createElement(Access)
    );

    expect(html).toContain("ACCESSO HOLD");
    expect(html).toContain("BCM SHADOW");
    expect(html).toContain("Copertura: N/D");
    expect(html).toContain("P / F / U / N: N/D");
    expect(html).toContain("Nessun punteggio");

    expect(html).toContain("RELEASE NOT GRANTED");
    expect(html).toContain("/onboarding/gate-06");
    expect(html).not.toContain("<input");
  });

  it("preserves the engine security contract", () => {
    expect(
      IPR_6GATE_CONTRACT.videoRequired
    ).toBe(false);

    expect(
      IPR_6GATE_CONTRACT
        .independentIdentityVerificationRequired
    ).toBe(true);

    expect(
      IPR_6GATE_CONTRACT.humanAuthorizationRequired
    ).toBe(true);

    expect(
      IPR_6GATE_CONTRACT.releaseAuthorized
    ).toBe(false);

    expect(
      IPR_6GATE_CONTRACT.runtimeActivation
    ).toBe(false);
  });
});
