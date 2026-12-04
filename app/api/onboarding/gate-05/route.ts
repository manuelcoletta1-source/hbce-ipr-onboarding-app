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
  getGateIssuer,
  requirePreviousGateCertificate
} from "@/lib/server/ipr-6gate-predecessor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(
  status: string,
  code: number,
  extra: Record<string, unknown> = {}
) {
  return NextResponse.json({
    status,
    ...extra,
    issuance_authorized: false,
    joker_c2_access: "DENIED"
  }, {
    status: code,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

export async function POST(request: NextRequest) {
  try {
    const issuer = getGateIssuer();

    const adapter =
      new OnboardingNextHttpTrustAdapter(
        new OnboardingSessionRuntimeOrchestrator(
          createNeonOnboardingSessionRepository(),
          createNeonOnboardingSessionLifecycleCommands()
        )
      );

    const authority = await adapter.authorize({
      request,
      requestPolicy: "STATE_CHANGING",
      requiredState: "CONTACT_VERIFIED"
    });

    if (
      !request.headers.get("content-type")
        ?.startsWith("application/json") ||
      request.headers.has("content-encoding")
    ) {
      return reply("INVALID_CONTENT_TYPE", 415);
    }

    const reader = request.body?.getReader();

    if (!reader) {
      return reply("BODY_REQUIRED", 400);
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      void reader.cancel().catch(() => {});
    }, 5000);

    try {
      while (true) {
        const part = await reader.read();

        if (timedOut) {
          return reply("REQUEST_TIMEOUT", 408);
        }

        if (part.done) break;

        size += part.value.byteLength;

        if (size > 65536) {
          await reader.cancel();
          return reply("REQUEST_TOO_LARGE", 413);
        }

        chunks.push(part.value);
      }
    } finally {
      clearTimeout(timer);
      reader.releaseLock();
    }

    let input;

    try {
      input = JSON.parse(
        Buffer.concat(chunks).toString("utf8")
      );
    } catch {
      return reply("INVALID_JSON", 400);
    }

    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).length !== 2 ||
      input.policyAccepted !== true
    ) {
      return reply("POLICY_ACCEPTANCE_REQUIRED", 400);
    }

    let previous;

    try {
      previous = await requirePreviousGateCertificate(
        authority,
        5,
        input.certificate
      );
    } catch {
      return reply("CERT04_INVALID", 403);
    }

    const rows = await issuer.sql.query(`
      SELECT
        onboarding_id,
        subject_id,
        revocation_state
      FROM hbce_onboardings
      WHERE onboarding_id = $1
        AND subject_id = $2
        AND revocation_state = 'clear'
    `, [
      authority.onboardingId,
      authority.subjectId
    ]);

    if (rows.length !== 1) {
      return reply("ONBOARDING_NOT_AUTHORIZED", 403);
    }

    return reply("HUMAN_REVIEW_REQUIRED", 202, {
      certificate04_verified: true,
      previous_payload_sha256:
        previous.payloadSha256,
      policy_acceptance_received: true,
      policy_acceptance_persisted: false,
      identity_verified: false,
      ipr_card_issued: false,
      certificate05_issued: false
    });

  } catch (error) {
    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return reply(
        "SESSION_NOT_AUTHORIZED",
        error.httpStatus
      );
    }

    return reply("GATE05_UNAVAILABLE", 503);
  }
}
