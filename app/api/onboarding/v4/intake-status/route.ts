import {
  NextResponse,
  type NextRequest
} from "next/server";

import {
  createNeonOnboardingSessionRepository
} from "@/lib/server/neon-onboarding-session-repository";

import {
  createNeonOnboardingSessionLifecycleCommands
} from "@/lib/server/neon-onboarding-session-lifecycle-commands";

import {
  OnboardingSessionRuntimeOrchestrator
} from "@/lib/server/onboarding-session-runtime";

import {
  OnboardingNextHttpTrustAdapter,
  OnboardingNextHttpTrustAdapterError
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  readIprV4IntakeReadiness
} from "@/lib/server/ipr-v4-intake-readiness";

import {
  IPR_V4_PROFILE
} from "@/lib/ipr-v4-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(
  status: number,
  available: boolean
) {
  return NextResponse.json(
    {
      ok: available,
      profile: IPR_V4_PROFILE,
      intake_available: available,
      certificate_issued: false,
      runtime_access_authorized: false,
      decision: "HOLD"
    },
    {
      status,
      headers: {
        "Cache-Control":
          "private, no-store, max-age=0",
        Vary: "Cookie"
      }
    }
  );
}

export async function GET(
  request: NextRequest
) {
  try {
    const repository =
      createNeonOnboardingSessionRepository();

    const lifecycle =
      createNeonOnboardingSessionLifecycleCommands();

    const sessionRuntime =
      new OnboardingSessionRuntimeOrchestrator(
        repository,
        lifecycle
      );

    const adapter =
      new OnboardingNextHttpTrustAdapter(
        sessionRuntime
      );

    const authority =
      await adapter.authorize({
        request,
        requestPolicy: "SAFE_READ",
        requiredState: "STARTED"
      });

    if (authority.issuedState !== "STARTED") {
      return response(403, false);
    }

    const available =
      await readIprV4IntakeReadiness(authority);

    return available
      ? response(200, true)
      : response(403, false);

  } catch (error) {
    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return response(error.httpStatus, false);
    }

    return response(503, false);
  }
}
