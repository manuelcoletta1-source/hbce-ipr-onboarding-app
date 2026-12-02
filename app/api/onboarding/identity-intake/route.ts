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
  evaluateIdentityIntake
} from "@/lib/ipr-identity-intake-contract";

import {
  parseStrictIntakeJson
} from "@/lib/ipr-strict-intake-json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8192;
const BODY_TIMEOUT_MS = 5000;

class BodyTimeoutError extends Error {}

function reply(
  status: number,
  valid: boolean,
  reason: string
) {
  return NextResponse.json(
    {
      declaration_format_valid: valid,
      reason,
      identity_assurance: "UNVERIFIED",
      identity_verified: false,
      source_proof_verified: false,
      persistence_confirmed: false,
      identity_gate_passed: false,
      authority_gate_passed: false,
      execution_gate_passed: false,
      ipr_issuance_authorized: false,
      runtime_authorization: false,
      legal_certification: false,
      joker_c2_access: "DENIED"
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

async function readBoundedBody(
  request: NextRequest
): Promise<Uint8Array | null> {
  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new BodyTimeoutError());
    }, BODY_TIMEOUT_MS);
  });

  try {
    while (true) {
      const part = await Promise.race([
        reader.read(),
        timeout
      ]);

      if (part.done) break;

      size += part.value.byteLength;

      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }

      chunks.push(part.value);
    }

    const output = new Uint8Array(size);
    let offset = 0;

    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return output;
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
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
      requestPolicy: "STATE_CHANGING",
      requiredState: "CONTACT_VERIFIED"
    });

    if (authority.issuedState !== "CONTACT_VERIFIED") {
      return reply(
        403, false, "CONTACT_AUTHORITY_REQUIRED"
      );
    }

    const contentType =
      request.headers.get("content-type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase();

    if (contentType !== "application/json") {
      return reply(
        415, false, "UNSUPPORTED_CONTENT_TYPE"
      );
    }

    const encoding =
      request.headers.get("content-encoding");

    if (
      encoding !== null &&
      encoding.toLowerCase() !== "identity"
    ) {
      return reply(
        415, false, "UNSUPPORTED_CONTENT_ENCODING"
      );
    }

    const declaredLength =
      request.headers.get("content-length");

    if (declaredLength !== null) {
      if (
        !/^[0-9]+$/.test(declaredLength) ||
        !Number.isSafeInteger(Number(declaredLength))
      ) {
        return reply(
          400, false, "INVALID_CONTENT_LENGTH"
        );
      }

      if (Number(declaredLength) > MAX_BODY_BYTES) {
        return reply(
          413, false, "BODY_TOO_LARGE"
        );
      }
    }

    const bytes = await readBoundedBody(request);

    if (bytes === null) {
      return reply(
        413, false, "BODY_MISSING_OR_TOO_LARGE"
      );
    }

    if (
      declaredLength !== null &&
      Number(declaredLength) !== bytes.byteLength
    ) {
      return reply(
        400, false, "CONTENT_LENGTH_MISMATCH"
      );
    }

    let input: unknown;

    try {
      const raw = new TextDecoder(
        "utf-8",
        { fatal: true }
      ).decode(bytes);

      input = parseStrictIntakeJson(raw);
    } catch {
      return reply(
        400, false, "INVALID_JSON"
      );
    }

    const serverDate =
      new Date().toISOString().slice(0, 10);

    const result =
      evaluateIdentityIntake(input, serverDate);

    if (!result.valid) {
      return reply(
        422, false, result.reason
      );
    }

    return reply(
      200,
      true,
      "DECLARATION_FORMAT_ACCEPTED_NOT_PERSISTED"
    );

  } catch (error) {
    if (error instanceof BodyTimeoutError) {
      return reply(
        408, false, "BODY_TIMEOUT"
      );
    }

    if (
      error instanceof OnboardingNextHttpTrustAdapterError
    ) {
      if (
        error.httpStatus === 401 ||
        error.httpStatus === 403
      ) {
        return reply(
          error.httpStatus,
          false,
          "SESSION_TRUST_FAILURE"
        );
      }
    }

    return reply(
      503, false, "DEPENDENCY_UNAVAILABLE"
    );
  }
}
