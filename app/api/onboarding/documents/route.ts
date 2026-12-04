import {
  NextResponse,
  type NextRequest
} from "next/server";

import {
  handleDocumentGate
} from "@/lib/server/ipr-document-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: false,
    reason: "DOCUMENT_ACQUISITION_NOT_QUALIFIED",
    identity_verified: false,
    ipr_issuance_authorized: false,
    joker_c2_access: "DENIED"
  }, {
    status: 503,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function POST(request?: NextRequest) {
  if (
    !request ||
    process.env.HBCE_GATE01_PREVIEW !== "1"
  ) return GET();

  return handleDocumentGate(3, request);
}
