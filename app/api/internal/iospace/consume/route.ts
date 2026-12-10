import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  createHash,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import {
  getLabGateVerifier
} from "@/lib/server/ipr-6gate-predecessor";

import {
  verifyIospaceHandoff
} from "@/lib/ipr-iospace-crypto";

import type {
  SignedIprIospaceHandoff
} from "@/lib/ipr-iospace-contract";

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
    runtime_activation: false,
    legalCertification: false
  }, {
    status: code,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

function authorized(req: NextRequest) {
  const expected =
    process.env.HBCE_IOSPACE_BRIDGE_SECRET;

  const supplied =
    req.headers.get("x-hbce-iospace-secret");

  if (
    !expected ||
    expected.length < 64 ||
    !supplied
  ) return false;

  return timingSafeEqual(
    createHash("sha256")
      .update(expected).digest(),
    createHash("sha256")
      .update(supplied).digest()
  );
}

export async function POST(req: NextRequest) {
  try {
    if (!authorized(req)) {
      return reply(
        "BRIDGE_AUTHORITY_DENIED", 403
      );
    }

    const issuer = getLabGateVerifier();

    if (
      !req.headers.get("content-type")
        ?.startsWith("application/json") ||
      req.headers.has("content-encoding")
    ) {
      return reply("INVALID_CONTENT_TYPE", 415);
    }

    const reader = req.body?.getReader();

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

        if (size > 32768) {
          await reader.cancel();
          return reply("REQUEST_TOO_LARGE", 413);
        }

        chunks.push(part.value);
      }
    } finally {
      clearTimeout(timer);
      reader.releaseLock();
    }

    let input: unknown;

    try {
      input = JSON.parse(
        Buffer.concat(chunks).toString("utf8")
      );
    } catch {
      return reply("INVALID_JSON", 400);
    }

    if (!verifyIospaceHandoff(
      input,
      issuer.keyId,
      issuer.publicKey
    )) {
      return reply("IOSPACE_SIGNATURE_INVALID", 403);
    }

    const handoff =
      input as SignedIprIospaceHandoff;

    const p = handoff.payload;

    const consumptionId =
      `consume_${randomUUID()}`;

    const result = await issuer.sql.query(`
      INSERT INTO hbce_ipr_v4_iospace_consumptions (
        handoff_id,
        consumption_id,
        runtime_ipr,
        audience
      )
      SELECT
        h.handoff_id,
        $2,
        $3,
        $4
      FROM hbce_ipr_v4_iospace_handoffs h
      JOIN hbce_ipr_v4_certificates c5
        ON c5.onboarding_id = h.onboarding_id
        AND c5.subject_id = h.subject_id
        AND c5.payload_sha256 =
          h.certificate05_sha256
      JOIN hbce_ipr_v4_certificates c6
        ON c6.onboarding_id = h.onboarding_id
        AND c6.subject_id = h.subject_id
        AND c6.payload_sha256 =
          h.certificate06_sha256
      WHERE h.handoff_id = $1
        AND h.payload_sha256 = $5
        AND h.issuer_signature = $6
        AND h.issuer_key_id = $7
        AND h.human_ipr = $8
        AND h.subject_id = $9
        AND h.onboarding_id = $10
        AND h.certificate05_sha256 = $11
        AND h.certificate06_sha256 = $12
        AND c5.certificate_id = $13
        AND c6.certificate_id = $14
        AND c5.gate_number = 5
        AND c6.gate_number = 6
        AND c6.previous_payload_sha256 =
          c5.payload_sha256
        AND h.issued_at = $15
        AND h.expires_at = $16
        AND h.expires_at > statement_timestamp()
      ON CONFLICT (handoff_id) DO NOTHING
      RETURNING handoff_id, consumption_id
    `, [
      p.handoffId,
      consumptionId,
      p.runtimeIpr,
      p.audience,
      handoff.payloadSha256,
      handoff.signature,
      handoff.issuerKeyId,
      p.humanIpr,
      p.subjectId,
      p.onboardingId,
      p.certificate05Sha256,
      p.certificate06Sha256,
      p.certificate05Id,
      p.certificate06Id,
      p.issuedAt,
      p.expiresAt
    ]);

    if (result.length !== 1) {
      return reply(
        "IOSPACE_CONSUMPTION_DENIED", 409
      );
    }

    if (
      result[0]?.handoff_id !== p.handoffId ||
      result[0]?.consumption_id !== consumptionId
    ) {
      return reply(
        "IOSPACE_CONSUMPTION_UNCONFIRMED", 503
      );
    }

    return reply("IOSPACE_CONSUMED", 200, {
      consumption_id: consumptionId,
      handoff_id: p.handoffId,
      human_ipr: p.humanIpr,
      certificate05_id: p.certificate05Id,
      certificate06_id: p.certificate06Id,
      payload_sha256: handoff.payloadSha256,
      runtime_ipr: p.runtimeIpr,
      scope: p.scope
    });

  } catch {
    return reply("IOSPACE_UNAVAILABLE", 503);
  }
}
