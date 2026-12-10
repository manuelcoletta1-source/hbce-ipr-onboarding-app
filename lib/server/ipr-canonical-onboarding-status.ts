import "server-only";

import {
  NextResponse,
  type NextRequest
} from "next/server";

import {
  OnboardingNextHttpTrustAdapterError,
  type OnboardingNextHttpTrustAdapter,
  type OnboardingHttpRequestPolicy
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
  type OnboardingCanonicalSubjectStateRepository
} from "@/lib/onboarding-canonical-subject-state";

export type CanonicalStatusDependencies = {
  trust: Pick<
    OnboardingNextHttpTrustAdapter,
    "authorize"
  >;

  canonical: Pick<
    OnboardingCanonicalSubjectStateRepository,
    "getByOnboardingId"
  >;
};

function unavailable(
  status: 401 | 403 | 503
) {
  return NextResponse.json(
    {
      ok: false,
      status: "error",
      data: null,
      error: {
        code: "ONBOARDING_STATUS_UNAVAILABLE"
      }
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}

/**
 * Minimized status projection.
 *
 * Session authority is resolved server-side.
 * No request body or query selects the subject.
 * No credential or runtime authority is issued.
 */
export async function readCanonicalOnboardingStatus(
  request: NextRequest,
  dependencies: CanonicalStatusDependencies,
  requestPolicy: OnboardingHttpRequestPolicy
) {
  try {
    const authority =
      await dependencies.trust.authorize({
        request,
        requestPolicy,
        requiredState: "STARTED"
      });

    if (
      authority.issuedState !== "STARTED" &&
      authority.issuedState !== "CONTACT_VERIFIED"
    ) {
      return unavailable(403);
    }

    if (
      typeof authority.subjectId !== "string" ||
      !authority.subjectId.trim() ||
      typeof authority.onboardingId !== "string" ||
      !authority.onboardingId.trim()
    ) {
      return unavailable(403);
    }

    const state =
      await dependencies.canonical
        .getByOnboardingId(
          authority.onboardingId
        );

    if (
      !state ||
      state.version !==
        ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION ||
      state.subjectId !== authority.subjectId ||
      state.onboardingId !== authority.onboardingId ||
      !Number.isSafeInteger(state.revision) ||
      state.revision < 0
    ) {
      return unavailable(503);
    }

    if (state.revocationState !== "clear") {
      return unavailable(403);
    }

    const reconciliationRequired =
      state.ipr !== null ||
      state.iprCard !== null ||
      state.operationalCertificate !== null ||
      state.latestPhase !== null;

    return NextResponse.json(
      {
        ok: true,
        status: "success",
        data: {
          source: "CANONICAL_SERVER_STATE",

          revision: state.revision,

          contact_session_state:
            authority.issuedState,

          existing_identity_reconciliation_required:
            reconciliationRequired,

          identity_verification_established: false,
          credential_issuance_authorized: false,
          runtime_access_authorized: false,

          decision: "HOLD"
        },
        error: null
      },
      {
        headers: {
          "Cache-Control": "private, no-store"
        }
      }
    );

  } catch (error) {

    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return unavailable(error.httpStatus);
    }

    return unavailable(503);
  }
}
