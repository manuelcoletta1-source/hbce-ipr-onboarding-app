import {
  describe,
  expect,
  it
} from "vitest";

import * as certificateActivate
  from "../app/api/certificate/activate/route";

import * as certificateStatus
  from "../app/api/certificate/status/route";

import * as cardIssue
  from "../app/api/ipr-card/issue/route";

import * as cardStatus
  from "../app/api/ipr-card/status/route";

const routes = [
  ["certificate activation GET",
    certificateActivate.GET],
  ["certificate activation POST",
    certificateActivate.POST],
  ["certificate status GET",
    certificateStatus.GET],
  ["certificate status POST",
    certificateStatus.POST],
  ["IPR Card issue GET",
    cardIssue.GET],
  ["IPR Card issue POST",
    cardIssue.POST],
  ["IPR Card status GET",
    cardStatus.GET],
  ["IPR Card status POST",
    cardStatus.POST]
] as const;

describe("Canonical credential release boundary", () => {
  for (const [label, handler] of routes) {
    it(`keeps ${label} fail-closed`, async () => {
      const response = await handler();

      expect(response.status).toBe(503);

      expect(
        response.headers.get("cache-control")
      ).toBe("private, no-store");

      expect(await response.json()).toEqual({
        ok: false,
        status: "error",
        message:
          "Canonical credential service unavailable.",
        data: null,
        error: {
          code: "CREDENTIAL_RELEASE_HOLD",
          details:
            "Credential issuance and authoritative status require the qualified canonical service."
        }
      });
    });
  }

  it("uses dynamic evaluation on all four routes", () => {
    expect(certificateActivate.dynamic)
      .toBe("force-dynamic");

    expect(certificateStatus.dynamic)
      .toBe("force-dynamic");

    expect(cardIssue.dynamic)
      .toBe("force-dynamic");

    expect(cardStatus.dynamic)
      .toBe("force-dynamic");
  });
});
