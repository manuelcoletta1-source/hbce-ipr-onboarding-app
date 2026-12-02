import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function blocked() {
  return NextResponse.json(
    {
      ok: false,
      reason: "DOCUMENT_ACQUISITION_NOT_QUALIFIED",
      identity_verified: false,
      ipr_issuance_authorized: false,
      joker_c2_access: "DENIED"
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function GET() {
  return blocked();
}

export async function POST() {
  return blocked();
}
