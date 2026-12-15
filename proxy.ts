import { NextResponse, type NextRequest } from "next/server";
import { evaluateUatEnvironment, allowsUatRequest, effectiveUatMode } from "@/lib/client-uat-boundary";

// A123-P4-S is a candidate for isolated registration only. No production promotion.
export function proxy(request: NextRequest) {
  const state = evaluateUatEnvironment(process.env);
  if (state.kind === "local") return NextResponse.next();
  if (state.kind === "denied" || request.nextUrl.origin !== state.origin) {
    return NextResponse.json({error: {code: "CLIENT_UAT_CONFIGURATION_HOLD"}}, {status: 503, headers: {"Cache-Control": "no-store"}});
  }
  const mode = state.kind === "production-registration" ? "registration-only" : effectiveUatMode(process.env);
  if (!allowsUatRequest(request.nextUrl.pathname, request.method, mode)) {
    return NextResponse.json({error: {code: "CLIENT_UAT_SCOPE_HOLD"}}, {status: 403, headers: {"Cache-Control": "no-store"}});
  }
  return NextResponse.next();
}
export const config = {matcher: ["/:path*"]};
