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
  issueGate06
} from "@/lib/server/ipr-gate06-issuance";

import {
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
    runtime_access_granted: false,
    legalCertification: false
  }, {
    status: code,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

export async function POST(request: NextRequest) {
  try {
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
      Object.keys(input).length !== 1 ||
      !input.certificate
    ) {
      return reply("CERT05_REQUIRED", 400);
    }

    let previous;

    try {
      previous =
        await requirePreviousGateCertificate(
          authority,
          6,
          input.certificate
        );
    } catch {
      return reply("CERT05_INVALID", 403);
    }

    const issued = await issueGate06(
      authority,
      previous
    );

    return reply("IOSPACE_HANDOFF_ISSUED", 201, {
      certificate05_verified: true,
      certificate06_issued: true,
      certificate: issued.certificate,
      handoff: issued.handoff,
      human_ipr: issued.humanIpr,
      runtime_activation: false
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

    return reply("GATE06_UNAVAILABLE", 503);
  }
}
