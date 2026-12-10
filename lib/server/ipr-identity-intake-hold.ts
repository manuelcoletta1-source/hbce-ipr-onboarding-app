import "server-only";

import { NextResponse } from "next/server";

type IntakeDomain =
  | "FISCAL_IDENTITY"
  | "CIVIL_IDENTITY"
  | "DOCUMENTARY_EVIDENCE"
  | "ADMINISTRATIVE_REVIEW";

/**
 * Temporary fail-closed boundary.
 *
 * No collection, provider invocation,
 * identity verification or review decision
 * is performed by this response.
 */
export function identityIntakeHold(
  domain: IntakeDomain
) {
  return NextResponse.json(
    {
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
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}
