import { NextResponse, type NextRequest } from "next/server";
import { createNeonOnboardingSessionRepository } from "@/lib/server/neon-onboarding-session-repository";
import { createNeonOnboardingSessionLifecycleCommands } from "@/lib/server/neon-onboarding-session-lifecycle-commands";
import { OnboardingSessionRuntimeOrchestrator } from "@/lib/server/onboarding-session-runtime";
import { OnboardingNextHttpTrustAdapter, OnboardingNextHttpTrustAdapterError } from "@/lib/server/onboarding-next-http-trust-adapter";

export const dynamic = "force-dynamic";

// Read-only progress. Never project a contact check as C07 or issue a grant.
export async function GET(request: NextRequest) {
  let status = 503;
  let contact = false;
  try {
    const runtime = new OnboardingSessionRuntimeOrchestrator(
      createNeonOnboardingSessionRepository(),
      createNeonOnboardingSessionLifecycleCommands()
    );
    const authority = await new OnboardingNextHttpTrustAdapter(runtime).authorize({
      request, requestPolicy: "SAFE_READ", requiredState: "CONTACT_VERIFIED"
    });
    if (authority.issuedState === "CONTACT_VERIFIED") {
      contact = true;
      status = 200;
    }
  } catch (error) {
    if (error instanceof OnboardingNextHttpTrustAdapterError) status = error.httpStatus;
  }
  return NextResponse.json({
    contact, certificate: "NOT_EVALUATED", runtime: "DENIED"
  }, { status, headers: { "Cache-Control": "private, no-store" } });
}
