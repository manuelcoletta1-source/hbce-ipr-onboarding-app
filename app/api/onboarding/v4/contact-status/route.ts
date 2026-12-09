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
  IPR_V4_PROFILE
} from "@/lib/ipr-v4-profile";

import { readIprV4ContactEvidence } from "@/lib/server/ipr-v4-contact-evidence";

import { buildIprV4ContactSource } from "@/lib/server/ipr-v4-contact-source";

import { getIprV4Workflow } from "@/lib/ipr-v4-workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "Vary": "Cookie"
};

function denied(status: number) {
  return NextResponse.json(
    {
      ok: false,
      profile: IPR_V4_PROFILE,
      gate: 1,
      contact_status: "NOT_ESTABLISHED",
      decision: "HOLD",
      workflow: getIprV4Workflow(false),
      certificate_issued: false,
      runtime_access_authorized: false
    },
    { status, headers: HEADERS }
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
      return denied(403);
    }

    const evidence =
      await readIprV4ContactEvidence(authority);

    if (!evidence) {
      return denied(503);
    }

    const source =
      buildIprV4ContactSource(
        authority,
        evidence
      );

    if (!source) {
      return denied(503);
    }

    // Source remains server-side.
    // Custody and CCL issuance are pending.



    return NextResponse.json(
      {
        ok: true,
        profile: IPR_V4_PROFILE,
        gate: 1,
        framework: "UNEBDO",
        source: "SERVER_SESSION_AUTHORITY",
        contact_status: "CONTACT_VERIFIED",
        civil_identity_verified: false,
        fiscal_identity_verified: false,
        certificate_issued: false,
        profile_activated: false,
        runtime_access_authorized: false,
        decision: "HOLD",
        workflow: getIprV4Workflow(true)
      },
      { headers: HEADERS }
    );
  } catch (error) {
    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return denied(error.httpStatus);
    }

    return denied(503);
  }
}
