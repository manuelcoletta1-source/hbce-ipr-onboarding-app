import {
  describe,
  expect,
  it
} from "vitest";

import * as fiscal
  from "../app/api/onboarding/fiscal/route";

import * as identity
  from "../app/api/onboarding/identity/route";

import * as documents
  from "../app/api/onboarding/documents/route";

import * as review
  from "../app/api/onboarding/review/route";

const routes = [
  ["FISCAL_IDENTITY", fiscal],
  ["CIVIL_IDENTITY", identity],
  ["DOCUMENTARY_EVIDENCE", documents],
  ["ADMINISTRATIVE_REVIEW", review]
] as const;

describe(
  "Unqualified identity intake boundary",
  () => {

    for (const [domain, route] of routes) {

      for (const method of [
        "GET", "POST"
      ] as const) {

        it(`${domain} ${method} remains HOLD`, async () => {

          const response =
            await route[method]();

          expect(response.status)
            .toBe(503);

          expect(
            response.headers.get("cache-control")
          ).toBe("private, no-store");

          expect(
            await response.json()
          ).toEqual({
            ok: false,
            status: "error",
            message:
              "Qualified identity service unavailable.",
            data: null,
            error: {
              code: "IDENTITY_INTAKE_HOLD",
              domain,
              details:
                "Approved policy, authenticated authority and qualified evidence sources are required."
            }
          });
        });
      }
    }

    it("keeps all identity routes dynamic", () => {
      for (const [, route] of routes) {
        expect(route.dynamic)
          .toBe("force-dynamic");
      }
    });
  }
);
