import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  createHash,
  timingSafeEqual
} from "node:crypto";

import {
  getLabGateVerifier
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

    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input)
    ) {
      return reply("INVALID_AUTHORITY_REQUEST", 400);
    }

    const p = input as Record<string, unknown>;

    const keys = [
      "humanIpr",
      "handoffId",
      "consumptionId",
      "certificate05Id",
      "certificate06Id",
      "handoffSha256"
    ];

    if (
      Object.keys(p).length !== keys.length ||
      keys.some(k =>
        typeof p[k] !== "string" ||
        String(p[k]).length === 0 ||
        String(p[k]).length > 160
      ) ||
      !/^IPR-[A-Z0-9]{12,80}$/.test(
        String(p.humanIpr)
      ) ||
      !/^[a-f0-9]{64}$/.test(
        String(p.handoffSha256)
      )
    ) {
      return reply("INVALID_AUTHORITY_REQUEST", 400);
    }

    const result = await issuer.sql.query(`
      SELECT
        h.human_ipr,
        h.handoff_id,
        h.payload_sha256,
        co.consumption_id,
        c5.certificate_id AS certificate05_id,
        c6.certificate_id AS certificate06_id,
        c5.payload_sha256 AS certificate05_sha256
      FROM hbce_ipr_v4_iospace_handoffs h

      JOIN hbce_ipr_v4_iospace_consumptions co
        ON co.handoff_id = h.handoff_id

      JOIN hbce_onboardings o
        ON o.onboarding_id = h.onboarding_id
        AND o.subject_id = h.subject_id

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

      JOIN hbce_operational_certificates oc
        ON oc.certificate_id = c5.certificate_id
        AND oc.payload_sha256 = c5.payload_sha256
        AND oc.onboarding_id = h.onboarding_id
        AND oc.subject_id = h.subject_id

      JOIN hbce_ipr_records i
        ON i.ipr_id = oc.ipr_id
        AND i.onboarding_id = h.onboarding_id
        AND i.subject_id = h.subject_id

      JOIN hbce_ipr_cards card
        ON card.ipr_card_id = oc.ipr_card_id
        AND card.ipr_id = i.ipr_id
        AND card.onboarding_id = h.onboarding_id
        AND card.subject_id = h.subject_id
        AND card.card_serial = oc.card_serial

      WHERE h.human_ipr = $1
        AND h.handoff_id = $2
        AND co.consumption_id = $3
        AND c5.certificate_id = $4
        AND c6.certificate_id = $5
        AND h.payload_sha256 = $6
        AND h.issuer_key_id = $7
        AND c6.issuer_key_id = $7
        AND c5.gate_number = 5
        AND c6.gate_number = 6
        AND c6.previous_payload_sha256 =
          c5.payload_sha256

        AND co.runtime_ipr = 'IPR-AI-0001'
        AND co.audience = 'HBCE-JOKER-C2'
        AND co.consumed_at >= h.issued_at
        AND co.consumed_at < h.expires_at
        AND co.consumed_at <= statement_timestamp()

        AND o.revocation_state = 'clear'
        AND i.ipr_id = h.human_ipr
        AND i.status = 'verified'
        AND card.status = 'issued'
        AND oc.status = 'active'
        AND oc.scope = 'JOKER_C2_ACCESS'

        AND NOT EXISTS (
          SELECT 1
          FROM hbce_revocations r
          WHERE r.onboarding_id = h.onboarding_id
            AND r.subject_id = h.subject_id
            AND r.revocation_state <> 'clear'
        )

      LIMIT 2
    `, [
      p.humanIpr,
      p.handoffId,
      p.consumptionId,
      p.certificate05Id,
      p.certificate06Id,
      p.handoffSha256,
      issuer.keyId
    ]);

    if (result.length !== 1) {
      return reply("IOSPACE_AUTHORITY_DENIED", 403);
    }

    return reply("IOSPACE_AUTHORITY_VERIFIED", 200, {
      ...result[0],
      scope: "JOKER_C2_ACCESS",
      runtime_ipr: "IPR-AI-0001",
      authority_verified: true
    });

  } catch {
    return reply("IOSPACE_AUTHORITY_UNAVAILABLE", 503);
  }
}
