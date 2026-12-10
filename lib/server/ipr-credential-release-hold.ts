import "server-only";

import { NextResponse } from "next/server";

/**
 * Temporary fail-closed boundary for legacy
 * credential routes pending canonical producer
 * reconciliation and qualification.
 *
 * Does not revoke existing credentials,
 * establish identity or grant access.
 */
export function credentialReleaseHold() {
  return NextResponse.json(
    {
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
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}
