import "server-only";

import {
  createHash,
  createPublicKey,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import { neon } from "@neondatabase/serverless";

import {
  verifyRecoveryAuthorization,
  type SignedRecoveryAuthorization
} from "./ipr-recovery-crypto";

import {
  RECOVERY_EXECUTION_SQL
} from "./ipr-recovery-execution-sql";

import {
  generateOnboardingSessionToken
} from "./onboarding-session-token";

import {
  createOnboardingSessionEventPayloadSha256,
  generateOnboardingSessionEventId
} from "./onboarding-session-event-crypto";

export async function executeAuthorizedRecovery(
  envelope: SignedRecoveryAuthorization,
  challenge: string
) {
  const url =
    process.env.HBCE_GATE01_LAB_DATABASE_URL;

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
    typeof challenge !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
    Buffer.from(challenge, "base64url")
      .toString("base64url") !== challenge
  ) {
    throw new Error("RECOVERY_CHALLENGE_INVALID");
  }

  const operatorKeyId =
    process.env.HBCE_GATE05_OPERATOR_KEY_ID;

  const operatorPublicKey =
    process.env.HBCE_GATE05_OPERATOR_PUBLIC_KEY;

  if (!operatorKeyId || !operatorPublicKey) {
    throw new Error("RECOVERY_OPERATOR_UNAVAILABLE");
  }

  const publicKey = createPublicKey(
    operatorPublicKey.replaceAll("\\n", "\n")
  );

  const now = new Date();
  const issuedAt = now.toISOString();

  const p = envelope?.payload;

  if (!p) {
    throw new Error("RECOVERY_AUTHORIZATION_DENIED");
  }

  const sql = neon(url);

  const rows = await sql`
    SELECT
      a.authorization_id,
      a.onboarding_id,
      a.subject_id,
      a.source_session_id,
      a.certificate01_id,
      a.certificate01_sha256,
      a.operator_key_id,
      a.authorization_scope,
      a.identity_evidence_sha256,
      a.expected_email_digest,
      a.expected_phone_digest,
      a.lookup_key_id,
      a.challenge_sha256,
      a.payload_sha256,
      a.signature,
      a.authorized_at,
      a.expires_at
    FROM hbce_ipr_recovery_authorizations a
    JOIN hbce_onboardings o
      ON o.onboarding_id = a.onboarding_id
     AND o.subject_id = a.subject_id
    WHERE a.authorization_id = ${p.authorizationId}
      AND a.expires_at > statement_timestamp()
      AND o.revocation_state = 'clear'
      AND NOT EXISTS (
        SELECT 1
        FROM hbce_ipr_recovery_consumptions c
        WHERE c.authorization_id =
              a.authorization_id
      )
    LIMIT 2
  `;

  if (rows.length !== 1) {
    throw new Error("RECOVERY_AUTHORIZATION_DENIED");
  }

  const r = rows[0];

  if (!r) {
    throw new Error(
      "RECOVERY_AUTHORIZATION_DENIED"
    );
  }

  if (
    !verifyRecoveryAuthorization(
      envelope,
      publicKey,
      {
        operatorKeyId,
        onboardingId: r.onboarding_id,
        subjectId: r.subject_id,
        sourceSessionId: r.source_session_id,
        certificate01Id: r.certificate01_id,
        certificate01Sha256:
          r.certificate01_sha256
      },
      now
    )
  ) {
    throw new Error("RECOVERY_SIGNATURE_DENIED");
  }

  if (
    r.payload_sha256 !== envelope.payloadSha256 ||
    r.signature !== envelope.signature ||
    r.operator_key_id !== p.operatorKeyId ||
    r.authorization_scope !== p.scope ||
    r.identity_evidence_sha256 !==
      p.identityEvidenceSha256 ||
    r.expected_email_digest !==
      p.expectedEmailDigest ||
    r.expected_phone_digest !==
      p.expectedPhoneDigest ||
    r.lookup_key_id !== p.lookupKeyId ||
    r.challenge_sha256 !== p.challengeSha256 ||
    new Date(r.authorized_at).toISOString() !==
      p.authorizedAt ||
    new Date(r.expires_at).toISOString() !==
      p.expiresAt
  ) {
    throw new Error("RECOVERY_REGISTRY_MISMATCH");
  }

  const challengeDigest = createHash("sha256")
    .update(challenge, "utf8")
    .digest("hex");

  if (
    !timingSafeEqual(
      Buffer.from(challengeDigest, "hex"),
      Buffer.from(p.challengeSha256, "hex")
    )
  ) {
    throw new Error("RECOVERY_CHALLENGE_DENIED");
  }

  const sessionId =
    "session_" + randomUUID();

  const consumptionId =
    "consumption_" + randomUUID();

  const token =
    generateOnboardingSessionToken();

  const rotatedEventId =
    generateOnboardingSessionEventId();

  const createdEventId =
    generateOnboardingSessionEventId();

  const rotatedHash =
    await createOnboardingSessionEventPayloadSha256({
      eventId: rotatedEventId,
      sessionId: p.sourceSessionId,
      eventType: "SESSION_ROTATED",
      occurredAt: issuedAt,
      payload: {
        reason: "authorized-contact-reconciliation",
        authorizationId: p.authorizationId,
        authorizationSha256: envelope.payloadSha256,
        successorSessionId: sessionId
      }
    });

  const createdHash =
    await createOnboardingSessionEventPayloadSha256({
      eventId: createdEventId,
      sessionId,
      eventType: "SESSION_CREATED",
      occurredAt: issuedAt,
      payload: {
        issuedState: "STARTED",
        reason: "authorized-contact-reconciliation",
        authorizationId: p.authorizationId,
        consumptionId,
        authorizationSha256: envelope.payloadSha256
      }
    });

  const result = await sql.transaction(tx => [
    tx.query(`
      SELECT onboarding_id
      FROM hbce_onboardings
      WHERE onboarding_id = $1
        AND subject_id = $2
      FOR UPDATE
    `, [p.onboardingId, p.subjectId]),

    tx.query(`
      SELECT session_id
      FROM hbce_onboarding_sessions
      WHERE session_id = $1
      FOR UPDATE
    `, [p.sourceSessionId]),

    tx.query(
      RECOVERY_EXECUTION_SQL,
      [
        p.authorizationId,
        envelope.payloadSha256,
        challengeDigest,
        sessionId,
        token.tokenSha256,
        issuedAt,
        rotatedEventId,
        rotatedHash,
        createdEventId,
        createdHash,
        consumptionId
      ]
    ),

    tx.query(`
      SELECT 1 / CASE WHEN EXISTS (
        SELECT 1
        FROM hbce_ipr_recovery_consumptions c
        JOIN hbce_ipr_recovery_authorizations a
          ON a.authorization_id =
             c.authorization_id
        JOIN hbce_onboarding_sessions s
          ON s.session_id =
             c.recovery_session_id
        JOIN hbce_onboardings o
          ON o.onboarding_id =
             s.onboarding_id
         AND o.subject_id =
             s.subject_id
        WHERE c.consumption_id = $1::text
          AND a.authorization_id = $2::text
          AND s.session_id = $3::text
          AND s.token_sha256 = $4::text
          AND s.subject_id = $5::text
          AND s.onboarding_id = $6::text
          AND s.rotated_from_session_id =
              $7::text
          AND a.payload_sha256 = $8::text
          AND s.absolute_expires_at =
              $9::timestamptz
          AND s.issued_state = 'STARTED'
          AND s.absolute_expires_at >
              statement_timestamp()
          AND o.revocation_state = 'clear'
          AND EXISTS (
            SELECT 1
            FROM hbce_onboarding_session_events e
            WHERE e.session_id = s.session_id
              AND e.event_seq = 0
              AND e.event_type = 'SESSION_CREATED'
              AND e.event_payload_sha256 =
                  $10::text
          )
          AND EXISTS (
            SELECT 1
            FROM hbce_onboarding_session_events e
            WHERE e.session_id = $7::text
              AND e.event_type = 'SESSION_ROTATED'
              AND (
                e.event_payload_sha256 = $11::text
                OR e.occurred_at <= a.authorized_at
              )
          )
      ) THEN 1 ELSE 0 END
        AS recovery_atomic_binding
    `, [
      consumptionId,
      p.authorizationId,
      sessionId,
      token.tokenSha256,
      p.subjectId,
      p.onboardingId,
      p.sourceSessionId,
      envelope.payloadSha256,
      p.expiresAt,
      createdHash,
      rotatedHash
    ])
  ]);

  const sessions = result[2];

  if (!sessions || sessions.length !== 1) {
    throw new Error(
      "RECOVERY_EXECUTION_DENIED"
    );
  }

  const session = sessions[0];

  if (
    !session ||
    session.session_id !== sessionId ||
    session.subject_id !== p.subjectId ||
    session.onboarding_id !== p.onboardingId ||
    session.issued_state !== "STARTED" ||
    session.token_sha256 !== token.tokenSha256 ||
    session.rotated_from_session_id !==
      p.sourceSessionId ||
    new Date(
      session.absolute_expires_at
    ).toISOString() !== p.expiresAt
  ) {
    throw new Error("RECOVERY_EXECUTION_DENIED");
  }

  return {
    rawToken: token.rawToken,
    sessionId,
    consumptionId,
    expiresAt: p.expiresAt,
    issuedState: "STARTED" as const
  };
}
