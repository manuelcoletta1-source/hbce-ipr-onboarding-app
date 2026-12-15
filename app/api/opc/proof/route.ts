import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// No canonical CCL issuance service has been qualified in this application.
// Never return demo hashes or proof references as issued operational evidence.
function hold() {
  return NextResponse.json({
    ok: false,
    status: "error",
    message: "Operational proof issuance is not enabled.",
    data: null,
    error: { code: "OPC_NOT_ISSUED", details: "Canonical issuance remains on hold." }
  }, {status: 503, headers: {"Cache-Control": "no-store"}});
}
export async function GET() { return hold(); }
export async function POST() { return hold(); }
