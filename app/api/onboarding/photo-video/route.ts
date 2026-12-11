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

import {
  acquirePersistentPhoto3
} from "@/lib/server/photo3-persistent-custody";

import {
  createNeonPhoto3AcquisitionRepository
} from "@/lib/server/neon-photo3-acquisition-repository";

import {
  createNeonPhoto3UploadIntentRepository
} from "@/lib/server/neon-photo3-upload-intent-repository";

import {
  createNeonPhoto3StatusRepository,
  type Photo3Status
} from "@/lib/server/neon-photo3-status-repository";

import {
  createNeonPrivateArtifactMetadataRepository
} from "@/lib/server/neon-private-artifact-repository";

import {
  createPrivateBlobArtifactStore
} from "@/lib/server/private-blob-artifact-store";

import {
  requirePreviousGateCertificate
} from "@/lib/server/ipr-6gate-predecessor";

import {
  issueGate04Certificate
} from "@/lib/server/ipr-gate04-issuance";

import type {
  SignedGateCertificate
} from "@/lib/server/ipr-6gate-certificate-crypto";

import {
  isV4CertificateChainEnabled
} from "@/lib/server/ipr-production-gate01-authority";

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

const statusRepository =
  createNeonPhoto3StatusRepository();

function custodyEnabled(): boolean {
  return process.env.HBCE_PHOTO3_CUSTODY_ENABLED
    === "true" && (
      process.env.VERCEL_ENV !== "production" ||
      isV4CertificateChainEnabled()
    );
}

function respond(
  body: object,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

function failure(
  status: number,
  code: string
) {
  return respond({
    ok: false,
    status: "error",
    data: {
      evidence_persisted: null,
      liveness_verified: false,
      joker_c2_access_status: "denied"
    },
    error: { code }
  }, status);
}

async function authorize(
  request: NextRequest,
  requestPolicy:
    "SAFE_READ" | "STATE_CHANGING"
) {
  return httpTrustAdapter.authorize({
    request,
    requestPolicy,
    requiredState: "CONTACT_VERIFIED"
  });
}

function authorizationFailure(
  error: unknown
) {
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

function projectStatus(
  current: Photo3Status | null
) {
  return {
    acquisition_id:
      current?.acquisitionId ?? null,
    custody_status:
      current?.status ?? "NOT_STARTED",
    intent_count:
      current?.intentCount ?? 0,
    linked_count:
      current?.linkedCount ?? 0,
    evidence_persisted:
      current?.status === "COMPLETE"
        ? true
        : current === null
          ? false
          : null,
    verification_status:
      "MANUAL_REVIEW_REQUIRED",
    liveness_verified: false,
    joker_c2_access_status: "denied"
  };
}

function statusResponse(
  current: Photo3Status | null
) {
  return respond({
    ok: true,
    status: "success",
    data: {
      mode: "PHOTO3_PRIVATE_CUSTODY",
      required_photos: [
        "FRONT", "LEFT", "RIGHT"
      ],
      video_required: false,
      max_request_bytes:
        PHOTO3_MAX_REQUEST_BYTES,
      evidence_persistence_available:
        custodyEnabled(),
      submission_allowed:
        custodyEnabled() && current === null,
      ...projectStatus(current)
    }
  });
}

export async function GET(
  request: NextRequest
) {
  let authority;

  try {
    authority = await authorize(
      request,
      "SAFE_READ"
    );
  } catch (error) {
    return authorizationFailure(error);
  }

  if (
    !authority.subjectId ||
    !authority.onboardingId
  ) {
    return failure(
      403,
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );
  }

  try {
    const current =
      await statusRepository.getActive(
        authority
      );

    return statusResponse(current);
  } catch {
    return failure(
      503,
      "PHOTO3_STATUS_UNAVAILABLE"
    );
  }
}

export async function POST(
  request: NextRequest
) {
  let authority;

  try {
    authority = await authorize(
      request,
      "STATE_CHANGING"
    );
  } catch (error) {
    return authorizationFailure(error);
  }

  if (
    !authority.subjectId ||
    !authority.onboardingId
  ) {
    return failure(
      403,
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );
  }

  if (!custodyEnabled()) {
    return failure(
      503,
      "PHOTO3_PRIVATE_CUSTODY_DISABLED"
    );
  }

  try {
    const current =
      await statusRepository.getActive(
        authority
      );

    if (current !== null) {
      return respond({
        ok: false,
        status: "conflict",
        data: projectStatus(current),
        error: {
          code: "PHOTO3_ACTIVE_ACQUISITION_EXISTS"
        }
      }, 409);
    }
  } catch {
    return failure(
      503,
      "PHOTO3_STATUS_UNAVAILABLE"
    );
  }

  let form: FormData;
  let previousCertificate:
    SignedGateCertificate | null = null;

  try {
    form = await readPhoto3Form(request);

    const previous = form.get("certificate");

    if (
      isV4CertificateChainEnabled()
    ) {
      if (
        !(previous instanceof File) ||
        previous.size < 1 ||
        previous.size > 32768 ||
        form.getAll("certificate").length !== 1
      ) {
        return failure(400, "CERT03_REQUIRED");
      }

      try {
        previousCertificate =
          await requirePreviousGateCertificate(
          authority,
          4,
          JSON.parse(await previous.text())
        );
      } catch {
        return failure(403, "CERT03_INVALID");
      }

      form.delete("certificate");

    } else if (previous !== null) {
      return failure(503, "V4_CHAIN_DISABLED");
    }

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

  try {
    const result =
      await acquirePersistentPhoto3(
        authority,
        form,
        {
          acquisitions:
            createNeonPhoto3AcquisitionRepository(),
          intents:
            createNeonPhoto3UploadIntentRepository(),
          blob:
            createPrivateBlobArtifactStore(),
          metadata:
            createNeonPrivateArtifactMetadataRepository()
        }
      );

    const confirmed =
      await statusRepository.getActive(
        authority
      );

    if (
      !confirmed ||
      confirmed.status !== "COMPLETE" ||
      confirmed.acquisitionId !==
        result.acquisitionId
    ) {
      return failure(
        503,
        "PHOTO3_COMPLETION_UNCONFIRMED"
      );
    }

    const certificate = previousCertificate
      ? await issueGate04Certificate(
          authority,
          previousCertificate,
          confirmed.acquisitionId
        )
      : null;

    return respond({
      ok: true,
      status: "success",
      data: {
        ...projectStatus(confirmed),
        ...(certificate ? { certificate } : {})
      }
    }, 201);

  } catch {
    // Never retry or delete automatically.
    // The persistent outcome may be uncertain.

    return failure(
      503,
      "PHOTO3_CUSTODY_UNCONFIRMED"
    );
  }
}
