import {
  describe,
  expect,
  it
} from "vitest";

import * as identity
  from "../app/api/onboarding/identity/route";

import * as documents
  from "../app/api/onboarding/documents/route";

import * as fiscal
  from "../app/api/onboarding/fiscal/route";

const routes = [
  {
    name: "identity",
    route: identity,
    reason: "IDENTITY_SOURCE_NOT_QUALIFIED"
  },
  {
    name: "documents",
    route: documents,
    reason: "DOCUMENT_ACQUISITION_NOT_QUALIFIED"
  },
  {
    name: "fiscal",
    route: fiscal,
    reason: "FISCAL_SOURCE_NOT_QUALIFIED"
  }
];

describe("Legacy identity demo boundary", () => {
  for (const entry of routes) {
    for (const method of ["GET", "POST"] as const) {
      it(
        `blocks ${entry.name} ${method}`,
        async () => {
          const response =
            await entry.route[method]();

          expect(response.status).toBe(503);

          expect(
            response.headers.get("cache-control")
          ).toBe("no-store");

          expect(await response.json()).toEqual({
            ok: false,
            reason: entry.reason,
            identity_verified: false,
            ipr_issuance_authorized: false,
            joker_c2_access: "DENIED"
          });
        }
      );
    }
  }
});
