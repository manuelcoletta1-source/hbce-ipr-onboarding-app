import "server-only";

import {
  parseDocumentDeclaration
} from "../ipr-document-declaration";

import {
  NextResponse,
  type NextRequest
} from "next/server";

import {
  createNeonOnboardingSessionRepository
} from "./neon-onboarding-session-repository";

import {
  createNeonOnboardingSessionLifecycleCommands
} from "./neon-onboarding-session-lifecycle-commands";

import {
  OnboardingNextHttpTrustAdapter,
  OnboardingNextHttpTrustAdapterError
} from "./onboarding-next-http-trust-adapter";

import {
  OnboardingSessionRuntimeOrchestrator
} from "./onboarding-session-runtime";

import {
  acquireDocumentGate
} from "./ipr-document-acquisition";

import {
  isV4CertificateChainEnabled
} from "./ipr-production-gate01-authority";

function reply(
  status: string,
  code: number,
  extra: Record<string, unknown> = {}
) {
  return NextResponse.json({
    status,
    ...extra,
    identity_verified: false,
    ipr_issuance_authorized: false,
    joker_c2_access: "DENIED"
  }, {
    status: code,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

export async function handleDocumentGate(
  gate: 2 | 3,
  request?: NextRequest
) {
  if (
    !request ||
    !isV4CertificateChainEnabled()
  ) {
    return reply("DOCUMENT_GATE_DISABLED", 503);
  }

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

    const contentType =
      request.headers.get("content-type") ?? "";

    if (
      !contentType.startsWith("multipart/form-data;") ||
      request.headers.has("content-encoding")
    ) {
      return reply("INVALID_CONTENT_TYPE", 415);
    }

    const reader = request.body?.getReader();

    if (!reader) {
      return reply("DOCUMENT_BODY_REQUIRED", 400);
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      void reader.cancel().catch(() => {});
    }, 15000);

    try {
      while (true) {
        const part = await reader.read();

        if (timedOut) {
          return reply("UPLOAD_TIMEOUT", 408);
        }

        if (part.done) break;

        size += part.value.byteLength;

        if (size > 4200000) {
          await reader.cancel();
          return reply("UPLOAD_TOO_LARGE", 413);
        }

        chunks.push(part.value);
      }
    } finally {
      clearTimeout(timer);
      reader.releaseLock();
    }

    const form = await new Response(
      new Uint8Array(Buffer.concat(chunks)),
      {
        headers: {
          "Content-Type": contentType
        }
      }
    ).formData();

    const keys = [...form.keys()];

    if (
      keys.length !== 4 ||
      !["certificate", "front", "back", "declaration"].every(
        k => form.getAll(k).length === 1
      )
    ) {
      return reply("DOCUMENT_FIELDS_INVALID", 400);
    }

    const previous = form.get("certificate");
    const front = form.get("front");
    const back = form.get("back");

    if (
      !(previous instanceof File) ||
      !(front instanceof File) ||
      !(back instanceof File) ||
      previous.size < 1 ||
      previous.size > 32768 ||
      front.size < 16 ||
      back.size < 16 ||
      front.size > 2000000 ||
      back.size > 2000000
    ) {
      return reply("DOCUMENT_FILES_INVALID", 400);
    }

    let input: unknown;

    try {
      input = JSON.parse(await previous.text());
    } catch {
      return reply("CERTIFICATE_INVALID", 400);
    }

    const rawDeclaration = form.get("declaration");

    if (
      typeof rawDeclaration !== "string" ||
      rawDeclaration.length > 4096
    ) {
      return reply("DECLARATION_INVALID", 400);
    }

    let declaration: Record<string, string>;

    try {
      declaration = parseDocumentDeclaration(
        gate,
        JSON.parse(rawDeclaration)
      );
    } catch {
      return reply("DECLARATION_INVALID", 400);
    }

    const certificate =
      await acquireDocumentGate(
        authority,
        gate,
        input,
        front,
        back,
        declaration
      );

    return reply("CERTIFICATE_ISSUED", 201, {
      certificate,
      custody_confirmed: true,
      declaration_acquired: true,
      document_match_verified: false,
      source_proof_verified: false
    });

  } catch (error) {
    if (
      error instanceof
      OnboardingNextHttpTrustAdapterError
    ) {
      return reply(
        "AUTHORITY_DENIED",
        error.httpStatus
      );
    }

    return reply("DOCUMENT_ACQUISITION_UNCONFIRMED", 503);
  }
}
