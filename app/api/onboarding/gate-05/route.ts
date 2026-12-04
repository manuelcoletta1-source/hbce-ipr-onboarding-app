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

import { randomUUID } from "node:crypto";

import policy from "@/lib/ipr-gate05-policy.json";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "@/lib/server/ipr-private-custody-atomic-sql";

import {
  issueGate05Certificate
} from "@/lib/server/ipr-gate05-issuance";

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
    issuance_authorized:
      status === "CERTIFICATE_ISSUED",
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
      Object.keys(input).length !== 4 ||
      input.policyAccepted !== true ||
      input.policyVersion !== policy.version ||
      input.policySha256 !== policy.sourceManifestSha256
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

    const ids = [
      authority.sessionId,
      authority.onboardingId,
      authority.subjectId
    ];

    const result = await issuer.sql.transaction(
      txn => [
        txn.query(
          ATOMIC_LOCK_ONBOARDING_SQL,
          [authority.onboardingId, authority.subjectId]
        ),

        txn.query(
          ATOMIC_LOCK_SESSION_SQL,
          ids
        ),

        txn.query(`
          INSERT INTO hbce_ipr_v4_gate05_requests (
            request_id,
            session_id,
            onboarding_id,
            subject_id,
            previous_payload_sha256,
            policy_version,
            policy_sha256,
            policy_accepted
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,true)
          ON CONFLICT (
            onboarding_id,
            subject_id,
            previous_payload_sha256,
            policy_sha256
          ) DO NOTHING
        `, [
          "gate05_" + randomUUID(),
          ...ids,
          previous.payloadSha256,
          policy.version,
          policy.sourceManifestSha256
        ]),

        txn.query(`
          SELECT request_id, requested_at
          FROM hbce_ipr_v4_gate05_requests
          WHERE onboarding_id = $1
            AND subject_id = $2
            AND previous_payload_sha256 = $3
            AND policy_sha256 = $4
            AND policy_version = $5
        `, [
          authority.onboardingId,
          authority.subjectId,
          previous.payloadSha256,
          policy.sourceManifestSha256,
          policy.version
        ])
      ],
      {
        isolationLevel: "ReadCommitted",
        readOnly: false
      }
    );

    const registered = result[3]?.[0];

    if (
      result[0]?.length !== 1 ||
      result[1]?.length !== 1 ||
      result[3]?.length !== 1 ||
      !registered
    ) {
      return reply("REQUEST_UNCONFIRMED", 503);
    }

    const issued = await issueGate05Certificate(
      authority,
      previous,
      registered.request_id
    );

    if (issued) {
      return reply("CERTIFICATE_ISSUED", 201, {
        request_id: registered.request_id,
        certificate04_verified: true,
        policy_acceptance_persisted: true,
        identity_verified: true,
        ipr_card_issued: true,
        certificate05_issued: true,
        certificate: issued.certificate,
        ipr_id: issued.iprId,
        ipr_card_id: issued.cardId,
        card_serial: issued.cardSerial,
        card_sha256: issued.cardHash
      });
    }

    return reply("HUMAN_REVIEW_REQUIRED", 202, {
      request_id: registered.request_id,
      certificate04_verified: true,
      previous_payload_sha256:
        previous.payloadSha256,
      policy_version: policy.version,
      policy_sha256: policy.sourceManifestSha256,
      policy_acceptance_received: true,
      policy_acceptance_persisted: true,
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
