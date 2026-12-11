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
  OnboardingNextHttpTrustAdapter,
  OnboardingNextHttpTrustAdapterError
} from "@/lib/server/onboarding-next-http-trust-adapter";

import {
  OnboardingSessionRuntimeOrchestrator
} from "@/lib/server/onboarding-session-runtime";

import {
  parseGate01Registration
} from "@/lib/server/ipr-gate01-issuance";

import {
  issueGate01WithNeon
} from "@/lib/server/ipr-gate01-neon";

import {
  isV4CertificateChainEnabled,
  resolveProductionGate01Authority
} from "@/lib/server/ipr-production-gate01-authority";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(
  data: Record<string, unknown>,
  status: number
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

export async function POST(
  request: NextRequest
) {
  try {
    if (process.env.VERCEL_ENV === "production") {
      if (!isV4CertificateChainEnabled()) {
        return reply({
          status: "PRODUCTION_GATE01_HOLD"
        }, 503);
      }

      try {
        resolveProductionGate01Authority();
      } catch {
        return reply({
          status: "PRODUCTION_GATE01_HOLD"
        }, 503);
      }
    } else if (
      process.env.HBCE_GATE01_PREVIEW !== "1" ||
      !process.env.DATABASE_URL ||
      process.env.DATABASE_URL !==
        process.env.HBCE_GATE01_LAB_DATABASE_URL
    ) {
      return reply({
        status: "PREVIEW_DISABLED"
      }, 503);
    }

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
      authority.issuedState !== "CONTACT_VERIFIED"
    ) {
      return reply({
        status: "CONTACT_AUTHORITY_REQUIRED"
      }, 403);
    }

    if (
      request.headers.get("content-type")
        ?.split(";")[0]?.trim() !==
          "application/json" ||
      request.headers.has("content-encoding")
    ) {
      return reply({
        status: "INVALID_CONTENT_TYPE"
      }, 415);
    }

    const reader = request.body?.getReader();

    if (!reader) {
      return reply({
        status: "REGISTRATION_INVALID"
      }, 400);
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      void reader.cancel().catch(() => {});
    }, 5000);

    let registration;

    try {
      while (true) {
        const part = await reader.read();

        if (timedOut) {
          return reply({
            status: "BODY_TIMEOUT"
          }, 408);
        }

        if (part.done) break;

        size += part.value.byteLength;

        if (size > 4096) {
          await reader.cancel();

          return reply({
            status: "BODY_TOO_LARGE"
          }, 413);
        }

        chunks.push(part.value);
      }

      registration = parseGate01Registration(
        JSON.parse(
          new TextDecoder("utf-8", {
            fatal: true
          }).decode(Buffer.concat(chunks))
        )
      );
    } catch {
      return reply({
        status: timedOut
          ? "BODY_TIMEOUT"
          : "REGISTRATION_INVALID"
      }, timedOut ? 408 : 400);
    } finally {
      clearTimeout(timer);
      reader.releaseLock();
    }

    const certificate =
      await issueGate01WithNeon(
        authority,
        registration
      );

    return reply({
      status: "CERTIFICATE_ISSUED",
      certificate,
      identity_verified: false,
      ipr_issuance_authorized: false,
      joker_c2_access: "DENIED"
    }, 201);

  } catch (error) {
    if (
      error instanceof
        OnboardingNextHttpTrustAdapterError
    ) {
      return reply({
        status: "AUTHORITY_DENIED"
      }, error.httpStatus);
    }

    return reply({
      status: "ISSUANCE_UNCONFIRMED"
    }, 503);
  }
}
