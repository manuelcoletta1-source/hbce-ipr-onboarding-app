import {
  NextResponse,
  type NextRequest
} from "next/server";

import {
  getGateIssuer
} from "@/lib/server/ipr-6gate-predecessor";

import {
  verifyGate05Decision,
  type SignedGate05Decision
} from "@/lib/server/ipr-gate05-decision";

import {
  ATOMIC_LOCK_ONBOARDING_SQL
} from "@/lib/server/ipr-private-custody-atomic-sql";

import policy from "@/lib/ipr-gate05-policy.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(status: string, code: number) {
  return NextResponse.json({
    status,
    certificate05_issued: false,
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

    if (
      !process.env.HBCE_GATE05_OPERATOR_PUBLIC_KEY ||
      !process.env.HBCE_GATE05_OPERATOR_KEY_ID
    ) {
      return reply(
        "OPERATOR_AUTHORITY_UNAVAILABLE", 503
      );
    }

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

    let decision: SignedGate05Decision;

    try {
      decision = JSON.parse(
        Buffer.concat(chunks).toString("utf8")
      );
    } catch {
      return reply("INVALID_JSON", 400);
    }

    const p = decision?.payload;

    if (
      !p ||
      typeof p.requestId !== "string" ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(
        p.requestId
      )
    ) {
      return reply("DECISION_DENIED", 403);
    }

    const expectedKeys = [
      "protocol",
      "decisionId",
      "requestId",
      "onboardingId",
      "subjectId",
      "operatorKeyId",
      "previousPayloadSha256",
      "policySha256",
      "identityEvidenceSha256",
      "decision",
      "identityVerified",
      "decidedAt"
    ].sort().join(",");

    if (
      Object.keys(p).sort().join(",") !==
        expectedKeys ||
      Object.keys(decision).sort().join(",") !==
        "payload,payloadSha256,signature"
    ) {
      return reply("DECISION_DENIED", 403);
    }

    const rows = await issuer.sql.query(`
      SELECT
        r.request_id,
        r.onboarding_id,
        r.subject_id,
        r.previous_payload_sha256,
        r.policy_sha256,
        r.requested_at
      FROM hbce_ipr_v4_gate05_requests r
      JOIN hbce_onboardings o
        ON o.onboarding_id = r.onboarding_id
        AND o.subject_id = r.subject_id
      WHERE r.request_id = $1
        AND r.policy_accepted = true
        AND r.policy_version = $2
        AND r.policy_sha256 = $3
        AND o.revocation_state = 'clear'
    `, [
      p.requestId,
      policy.version,
      policy.sourceManifestSha256
    ]);

    const row = rows[0];

    if (rows.length !== 1 || !row) {
      return reply("DECISION_DENIED", 403);
    }

    const valid = verifyGate05Decision(
      decision,
      {
        requestId: row.request_id,
        onboardingId: row.onboarding_id,
        subjectId: row.subject_id,
        previousPayloadSha256:
          row.previous_payload_sha256,
        policySha256: row.policy_sha256,
        requestedAt: new Date(
          row.requested_at
        ).toISOString()
      }
    );

    if (!valid) {
      return reply("DECISION_DENIED", 403);
    }

    const result = await issuer.sql.transaction(
      txn => [
        txn.query(
          ATOMIC_LOCK_ONBOARDING_SQL,
          [p.onboardingId, p.subjectId]
        ),

        txn.query(`
          INSERT INTO hbce_ipr_v4_gate05_decisions (
            decision_id,
            request_id,
            operator_key_id,
            decision,
            identity_verified,
            identity_evidence_sha256,
            payload_sha256,
            signature,
            decided_at
          )
          SELECT
            $1,$2,$3,$4,$5,$6,$7,$8,$9
          FROM hbce_ipr_v4_gate05_requests r
          JOIN hbce_onboardings o
            ON o.onboarding_id = r.onboarding_id
            AND o.subject_id = r.subject_id
          WHERE r.request_id = $2
            AND r.onboarding_id = $10
            AND r.subject_id = $11
            AND r.previous_payload_sha256 = $12
            AND r.policy_sha256 = $13
            AND o.revocation_state = 'clear'
            AND NOT EXISTS (
              SELECT 1
              FROM hbce_revocations v
              WHERE v.onboarding_id = r.onboarding_id
                AND v.subject_id = r.subject_id
                AND v.revocation_state <> 'clear'
            )
          ON CONFLICT (request_id) DO NOTHING
        `, [
          p.decisionId,
          p.requestId,
          p.operatorKeyId,
          p.decision,
          p.identityVerified,
          p.identityEvidenceSha256,
          decision.payloadSha256,
          decision.signature,
          p.decidedAt,
          p.onboardingId,
          p.subjectId,
          p.previousPayloadSha256,
          p.policySha256
        ]),

        txn.query(`
          SELECT decision_id, payload_sha256, signature
          FROM hbce_ipr_v4_gate05_decisions
          WHERE request_id = $1
        `, [p.requestId])
      ],
      {
        isolationLevel: "ReadCommitted",
        readOnly: false
      }
    );

    const registered = result[2]?.[0];

    if (
      result[0]?.length !== 1 ||
      result[2]?.length !== 1 ||
      !registered ||
      registered.decision_id !== p.decisionId ||
      registered.payload_sha256 !==
        decision.payloadSha256 ||
      registered.signature !== decision.signature
    ) {
      return reply("DECISION_UNCONFIRMED", 409);
    }

    return reply("SIGNED_DECISION_RECORDED", 200);

  } catch {
    return reply("DECISION_SERVICE_UNAVAILABLE", 503);
  }
}
