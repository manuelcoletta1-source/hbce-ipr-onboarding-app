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
  readPhoto3Form
} from "@/lib/server/photo3-http-body";

import {
  parsePhoto3Form,
  PHOTO3_MAX_REQUEST_BYTES
} from "@/lib/server/photo3-multipart";

export const runtime = "nodejs";

const sessionRuntime =
  new OnboardingSessionRuntimeOrchestrator(
    createNeonOnboardingSessionRepository(),
    createNeonOnboardingSessionLifecycleCommands()
  );

const httpTrustAdapter =
  new OnboardingNextHttpTrustAdapter(
    sessionRuntime
  );

function failure(
  status: number,
  code: string
) {
  return NextResponse.json(
    {
      ok: false,
      status: "error",
      data: {
        evidence_persisted: false,
        liveness_verified: false,
        joker_c2_access_status: "denied"
      },
      error: { code }
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      status: "hold",
      data: {
        mode: "PHOTO3_VALIDATION_ONLY",
        required_photos: [
          "FRONT", "LEFT", "RIGHT"
        ],
        video_required: false,
        max_request_bytes:
          PHOTO3_MAX_REQUEST_BYTES,
        evidence_persistence_available: false,
        liveness_verified: false,
        joker_c2_access_status: "denied"
      }
    },
    {
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST(
  request: NextRequest
) {
  try {
    const authority =
      await httpTrustAdapter.authorize({
        request,
        requestPolicy: "STATE_CHANGING",
        requiredState: "CONTACT_VERIFIED"
      });

    if (
      !authority.subjectId ||
      !authority.onboardingId
    ) {
      return failure(
        403,
        "PHOTO3_AUTHORITY_BINDING_REQUIRED"
      );
    }
  } catch (error) {
    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return failure(
        error.httpStatus,
        "PHOTO3_SESSION_NOT_AUTHORIZED"
      );
    }

    return failure(
      503,
      "PHOTO3_SESSION_TRUST_UNAVAILABLE"
    );
  }

  try {
    const form = await readPhoto3Form(request);

    await parsePhoto3Form(form);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "PHOTO3_REQUEST_TOO_LARGE"
    ) {
      return failure(
        413,
        "PHOTO3_REQUEST_TOO_LARGE"
      );
    }

    return failure(
      400,
      "PHOTO3_EVIDENCE_INVALID"
    );
  }

  // Validation does not establish custody.
  // No certificate or identity authority is issued.

  return failure(
    503,
    "PHOTO3_PRIVATE_CUSTODY_NOT_AVAILABLE"
  );
}
