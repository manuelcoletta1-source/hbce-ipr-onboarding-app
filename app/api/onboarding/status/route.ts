import type { NextRequest } from "next/server";

import {
  createNeonCanonicalSubjectStateRepository
} from "@/lib/server/neon-canonical-subject-state-repository";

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
  OnboardingNextHttpTrustAdapter
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  readCanonicalOnboardingStatus
} from "@/lib/server/ipr-canonical-onboarding-status";

export const dynamic = "force-dynamic";

const runtime =
  new OnboardingSessionRuntimeOrchestrator(
    createNeonOnboardingSessionRepository(),
    createNeonOnboardingSessionLifecycleCommands()
  );

const dependencies = {
  trust:
    new OnboardingNextHttpTrustAdapter(runtime),

  canonical:
    createNeonCanonicalSubjectStateRepository()
};

export async function GET(
  request: NextRequest
) {
  return readCanonicalOnboardingStatus(
    request,
    dependencies,
    "SAFE_READ"
  );
}

export async function POST(
  request: NextRequest
) {
  return readCanonicalOnboardingStatus(
    request,
    dependencies,
    "STATE_CHANGING"
  );
}
