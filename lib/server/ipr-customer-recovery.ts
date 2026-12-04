import "server-only";

import {
  createHash,
  randomBytes,
  randomUUID
} from "node:crypto";

import {
  getGateIssuer
} from "./ipr-6gate-predecessor";

import {
  verifyGateCertificate,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

function sha256(value: string): string {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

export async function createCustomerRecoveryRequest(
  input: unknown
) {
  const url = process.env.HBCE_GATE01_LAB_DATABASE_URL;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !url ||
    url !== process.env.DATABASE_URL ||
    new URL(url).hostname !==
      "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech"
  ) {
    throw new Error("RECOVERY_ENVIRONMENT_DENIED");
  }

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).sort().join(",") !==
      "payload,payloadSha256,signature"
  ) {
    throw new Error("CERTIFICATE_INVALID");
  }

  const certificate =
    input as SignedGateCertificate;

  const p = certificate.payload;

  if (
    !p ||
    p.gate !== 1 ||
    p.previousPayloadSha256 !== null
  ) {
    throw new Error("CERTIFICATE_INVALID");
  }

  const issuer = getGateIssuer();

  if (!verifyGateCertificate(
    certificate,
    issuer.publicKey,
    {
      subjectId: p.subjectId,
      onboardingId: p.onboardingId,
      issuerKeyId: issuer.keyId,
      gate: 1,
      previousPayloadSha256: null
    }
  )) {
    throw new Error("CERTIFICATE_DENIED");
  }

  const requestId =
    "customer_recovery_" + randomUUID();

  const eventId =
    "customer_recovery_event_" + randomUUID();

  const token =
    randomBytes(32).toString("base64url");

  const tokenSha256 = sha256(token);

  const clock = await issuer.sql`
    SELECT statement_timestamp() AS current_time
  `;

  const clockRow = clock[0];

  if (
    clock.length !== 1 ||
    !clockRow ||
    !clockRow.current_time
  ) {
    throw new Error("RECOVERY_CLOCK_UNAVAILABLE");
  }

  const clockTime = new Date(
    clockRow.current_time
  );

  if (!Number.isFinite(clockTime.getTime())) {
    throw new Error("RECOVERY_CLOCK_INVALID");
  }

  const requestedAt = clockTime.toISOString();

  const expiresAt = new Date(
    Date.parse(requestedAt) + 86400000
  ).toISOString();

  const eventPayload = {
    protocol: "HBCE-CUSTOMER-RECOVERY-EVENT-v1",
    eventId,
    requestId,
    sequenceNumber: 1,
    eventType: "REQUEST_RECEIVED",
    evidenceSha256: certificate.payloadSha256,
    previousEventSha256: null,
    occurredAt: requestedAt
  };

  const eventSha256 = sha256(
    "HBCE-CUSTOMER-RECOVERY-EVENT-v1\n" +
    stableStringify(eventPayload)
  );

  const result = await issuer.sql.transaction(
    tx => [
      tx.query(`
        SELECT onboarding_id
        FROM hbce_onboardings
        WHERE onboarding_id = $1
          AND subject_id = $2
          AND revocation_state = 'clear'
        FOR UPDATE
      `, [
        p.onboardingId,
        p.subjectId
      ]),

      tx.query(`
        INSERT INTO hbce_ipr_customer_recovery_requests (
          request_id,
          onboarding_id,
          subject_id,
          certificate_id,
          certificate_sha256,
          request_token_sha256,
          requested_at,
          expires_at
        )
        SELECT
          $1,$2,$3,$4,$5,$6,$7,$8
        FROM hbce_ipr_v4_certificates c
        JOIN hbce_onboardings o
          ON o.onboarding_id = c.onboarding_id
          AND o.subject_id = c.subject_id
        WHERE c.certificate_id = $4
          AND c.onboarding_id = $2
          AND c.subject_id = $3
          AND c.payload_sha256 = $5
          AND c.gate_number = 1
          AND c.issuer_key_id = $9
          AND c.issuer_signature = $10
          AND c.evidence_sha256 = $11
          AND c.previous_payload_sha256 IS NULL
          AND c.issued_at = $12::timestamptz
          AND o.revocation_state = 'clear'
          AND NOT EXISTS (
            SELECT 1
            FROM hbce_ipr_customer_recovery_requests r
            WHERE r.onboarding_id = $2
              AND r.subject_id = $3
              AND r.expires_at > statement_timestamp()
          )
        RETURNING request_id
      `, [
        requestId,
        p.onboardingId,
        p.subjectId,
        p.certificateId,
        certificate.payloadSha256,
        tokenSha256,
        requestedAt,
        expiresAt,
        issuer.keyId,
        certificate.signature,
        p.evidenceSha256,
        p.issuedAt
      ]),

      tx.query(`
        INSERT INTO hbce_ipr_customer_recovery_events (
          event_id,
          request_id,
          sequence_number,
          event_type,
          evidence_sha256,
          previous_event_sha256,
          event_sha256,
          occurred_at
        )
        SELECT
          $1,$2,1,'REQUEST_RECEIVED',
          $3,NULL,$4,$5
        FROM hbce_ipr_customer_recovery_requests r
        WHERE r.request_id = $2
          AND r.request_token_sha256 = $6
        RETURNING event_id
      `, [
        eventId,
        requestId,
        certificate.payloadSha256,
        eventSha256,
        requestedAt,
        tokenSha256
      ])
    ],
    {
      isolationLevel: "ReadCommitted",
      readOnly: false
    }
  );

  if (
    result[0]?.length !== 1 ||
    result[1]?.length !== 1 ||
    result[2]?.length !== 1 ||
    result[1]?.[0]?.request_id !== requestId ||
    result[2]?.[0]?.event_id !== eventId
  ) {
    throw new Error("RECOVERY_REQUEST_DENIED");
  }

  return {
    requestId,
    token,
    expiresAt,
    status: "REQUEST_RECEIVED" as const
  };
}

export async function readCustomerRecoveryStatus(
  token: string
) {
  const url = process.env.HBCE_GATE01_LAB_DATABASE_URL;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !url ||
    url !== process.env.DATABASE_URL ||
    new URL(url).hostname !==
      "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech"
  ) {
    throw new Error("RECOVERY_ENVIRONMENT_DENIED");
  }

  if (
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    Buffer.from(token, "base64url")
      .toString("base64url") !== token
  ) {
    throw new Error("RECOVERY_TOKEN_DENIED");
  }

  const issuer = getGateIssuer();

  const rows = await issuer.sql.query(`
    SELECT
      r.request_id,
      r.expires_at,
      e.event_type
    FROM hbce_ipr_customer_recovery_requests r
    JOIN hbce_onboardings o
      ON o.onboarding_id = r.onboarding_id
      AND o.subject_id = r.subject_id
    JOIN LATERAL (
      SELECT event_type
      FROM hbce_ipr_customer_recovery_events
      WHERE request_id = r.request_id
      ORDER BY sequence_number DESC
      LIMIT 1
    ) e ON true
    WHERE r.request_token_sha256 = $1
      AND r.expires_at > statement_timestamp()
      AND o.revocation_state = 'clear'
    LIMIT 2
  `, [sha256(token)]);

  const row = rows[0];

  if (
    rows.length !== 1 ||
    !row ||
    row.event_type !== "REQUEST_RECEIVED"
  ) {
    throw new Error("RECOVERY_STATUS_DENIED");
  }

  return {
    request_id: row.request_id,
    status: "REQUEST_RECEIVED" as const,
    expires_at: new Date(
      row.expires_at
    ).toISOString(),
    authorization_granted: false as const
  };
}
