import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  createCustomerRecoveryRequest
} from "@/lib/server/ipr-customer-recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function denied(status: number) {
  return NextResponse.json(
    {
      ok: false,
      error: "RECOVERY_REQUEST_UNAVAILABLE"
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST(request: NextRequest) {
  const origin = process.env.HBCE_APP_ORIGIN;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !origin ||
    request.headers.get("origin") !== origin ||
    request.nextUrl.origin !== origin
  ) {
    return denied(403);
  }

  if (
    request.headers.get("content-type")
      ?.split(";")[0]?.trim().toLowerCase()
      !== "application/json" ||
    request.headers.has("content-encoding")
  ) {
    return denied(415);
  }

  const reader = request.body?.getReader();

  if (!reader) return denied(400);

  const chunks: Uint8Array[] = [];
  let size = 0;
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 5000);

  let certificate: unknown;

  try {
    while (true) {
      const part = await reader.read();

      if (timedOut) return denied(408);
      if (part.done) break;

      size += part.value.byteLength;

      if (size > 16384) {
        await reader.cancel();
        return denied(413);
      }

      chunks.push(part.value);
    }

    certificate = JSON.parse(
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

  try {
    const recovery =
      await createCustomerRecoveryRequest(
        certificate
      );

    const response = NextResponse.json(
      {
        ok: true,
        data: {
          request_id: recovery.requestId,
          status: recovery.status,
          expires_at: recovery.expiresAt,
          authorization_granted: false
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
      "__Host-hbce-recovery-request",
      recovery.token,
      {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: 86400
      }
    );

    return response;
  } catch {
    return denied(403);
  }
}
