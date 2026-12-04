import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  verifyAdminReadAuthority
} from "@/lib/server/ipr-admin-authority";

import {
  getGateIssuer
} from "@/lib/server/ipr-6gate-predecessor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store",
    "Vary": "Authorization"
  };

  function denied(status: number) {
    return NextResponse.json(
      {
        ok: false,
        error: "ADMIN_READ_UNAVAILABLE"
      },
      { status, headers }
    );
  }

  const origin = process.env.HBCE_APP_ORIGIN;

  if (
    !origin ||
    request.nextUrl.origin !== origin
  ) {
    return denied(403);
  }

  const authorization =
    request.headers.get("authorization");

  if (
    !authorization ||
    !authorization.startsWith("Bearer ") ||
    !verifyAdminReadAuthority(
      authorization.slice(7)
    )
  ) {
    return denied(403);
  }

  try {
    const issuer = getGateIssuer();

    const rows = await issuer.sql.query(`
      SELECT
        r.request_id,
        r.requested_at,
        r.expires_at,
        e.event_type AS status
      FROM hbce_ipr_customer_recovery_requests r
      JOIN hbce_onboardings o
        ON o.onboarding_id = r.onboarding_id
        AND o.subject_id = r.subject_id
      JOIN LATERAL (
        SELECT event_type
        FROM hbce_ipr_customer_recovery_events
        WHERE request_id = r.request_id
        ORDER BY sequence_number DESC
        LIMIT 1
      ) e ON true
      WHERE r.expires_at > statement_timestamp()
        AND o.revocation_state = 'clear'
        AND e.event_type = 'REQUEST_RECEIVED'
      ORDER BY r.requested_at ASC
      LIMIT 100
    `);

    return NextResponse.json(
      {
        ok: true,
        scope: "RECOVERY_QUEUE_READ_ONLY",
        approval_authorized: false,
        requests: rows
      },
      {
        status: 200,
        headers
      }
    );

  } catch {
    return denied(503);
  }
}
