import { NextRequest, NextResponse } from "next/server";

import {
  executeAuthorizedRecovery
} from "@/lib/server/ipr-recovery-execution";

import {
  type SignedRecoveryAuthorization
} from "@/lib/server/ipr-recovery-crypto";

import {
  createOnboardingSessionCookieDescriptor
} from "@/lib/server/onboarding-session-cookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function denied(status: number) {
  return NextResponse.json(
    {
      ok: false,
      error: "RECOVERY_DENIED"
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST(
  request: NextRequest
) {
  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production"
  ) {
    return denied(403);
  }

  const origin = process.env.HBCE_APP_ORIGIN;

  if (
    !origin ||
    request.headers.get("origin") !== origin ||
    request.nextUrl.origin !== origin
  ) {
    return denied(403);
  }

  const contentType =
    request.headers.get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();

  if (contentType !== "application/json") {
    return denied(415);
  }

  const reader = request.body?.getReader();

  if (!reader) {
    return denied(400);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 5000);

  let body: unknown;

  try {
    while (true) {
      const result = await reader.read();

      if (result.done) break;

      total += result.value.byteLength;

      if (total > 16384) {
        await reader.cancel();
        return denied(413);
      }

      chunks.push(result.value);
    }

    if (timedOut) {
      return denied(408);
    }

    body = JSON.parse(
      new TextDecoder("utf-8", {
        fatal: true
      }).decode(Buffer.concat(chunks))
    );
  } catch {
    return denied(400);
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return denied(400);
  }

  const input =
    body as Record<string, unknown>;

  if (
    Object.keys(input).sort().join(",") !==
      "authorization,challenge" ||
    typeof input.challenge !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(
      input.challenge
    ) ||
    !input.authorization ||
    typeof input.authorization !== "object" ||
    Array.isArray(input.authorization)
  ) {
    return denied(400);
  }

  try {
    const recovery =
      await executeAuthorizedRecovery(
        input.authorization as
          SignedRecoveryAuthorization,
        input.challenge
      );

    const remaining = Math.floor(
      (
        Date.parse(recovery.expiresAt) -
        Date.now()
      ) / 1000
    );

    if (
      !Number.isFinite(remaining) ||
      remaining <= 0 ||
      remaining > 900
    ) {
      return denied(403);
    }

    const cookie =
      createOnboardingSessionCookieDescriptor(
        recovery.rawToken
      );

    const response = NextResponse.json(
      {
        ok: true,
        data: {
          status: "RECOVERY_STARTED",
          issued_state: "STARTED",
          email_verification_required: true,
          phone_verification_required: true,
          expires_at: recovery.expiresAt
        }
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );

    response.cookies.set(
      cookie.name,
      cookie.value,
      {
        ...cookie.options,
        maxAge: remaining
      }
    );

    return response;

  } catch {
    return denied(403);
  }
}
