import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  readCustomerRecoveryStatus
} from "@/lib/server/ipr-customer-recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store",
    "Vary": "Cookie"
  };

  function unavailable(status: number) {
    return NextResponse.json(
      {
        ok: false,
        error: "RECOVERY_STATUS_UNAVAILABLE"
      },
      { status, headers }
    );
  }

  const origin = process.env.HBCE_APP_ORIGIN;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !origin ||
    request.nextUrl.origin !== origin
  ) {
    return unavailable(403);
  }

  const token = request.cookies.get(
    "__Host-hbce-recovery-request"
  )?.value;

  if (!token) {
    return unavailable(401);
  }

  try {
    const data =
      await readCustomerRecoveryStatus(token);

    return NextResponse.json(
      { ok: true, data },
      { status: 200, headers }
    );

  } catch {
    return unavailable(403);
  }
}
