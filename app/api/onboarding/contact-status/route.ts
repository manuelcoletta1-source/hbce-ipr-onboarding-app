import { NextResponse, type NextRequest } from "next/server";

import {
  createNeonOnboardingSessionRepository
} from "@/lib/server/neon-onboarding-session-repository";

import {
  createNeonOnboardingSessionLifecycleCommands
} from "@/lib/server/neon-onboarding-session-lifecycle-commands";

import {
  OnboardingNextHttpTrustAdapter,
  OnboardingNextHttpTrustAdapterError
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  OnboardingSessionRuntimeOrchestrator
} from "@/lib/server/onboarding-session-runtime";

import {readPilotContactEvidence} from "@/lib/server/hbce-contact-evidence-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(verified: boolean, status: number) {
  return NextResponse.json(
    {
      contact_verified: verified,
      identity_verified: false,
      ipr_issuance_authorized: false,
      joker_c2_access: "DENIED"
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function GET(request: NextRequest) {
  try {
    const repository =
      createNeonOnboardingSessionRepository();

    const lifecycle =
      createNeonOnboardingSessionLifecycleCommands();

    const adapter =
      new OnboardingNextHttpTrustAdapter(
        new OnboardingSessionRuntimeOrchestrator(
          repository,
          lifecycle
        )
      );

    const authority = await adapter.authorize({
      request,
      requestPolicy: "SAFE_READ",
      requiredState: "CONTACT_VERIFIED"
    });

    if (authority.issuedState !== "CONTACT_VERIFIED") {
      return reply(false, 403);
    }

    if (process.env.HBCE_CLIENT_UAT &&
        !await readPilotContactEvidence(authority)) {
      return reply(false, 403);
    }

    return reply(true, 200);
  } catch (error) {
    if (
      error instanceof OnboardingNextHttpTrustAdapterError
    ) {
      if (error.httpStatus === 401) {
        return reply(false, 401);
      }

      if (error.httpStatus === 403) {
        return reply(false, 403);
      }
    }

    return reply(false, 503);
  }
}
