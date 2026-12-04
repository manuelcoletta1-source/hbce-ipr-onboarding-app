import {
  createHash,
  createPublicKey,
  verify
} from "node:crypto";

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { neon } from "@neondatabase/serverless";

const PROFILE =
  "HBCE-IPR-RECOVERY-AUTHORIZATION-v1";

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

const path = process.argv[2];

if (!path) {
  throw new Error(
    "USAGE: signed-authorization.json"
  );
}

const raw = readFileSync(path);

if (
  raw.length < 1 ||
  raw.length > 14000
) {
  throw new Error("AUTHORIZATION_SIZE_INVALID");
}

const envelope = JSON.parse(
  raw.toString("utf8")
);

if (
  !envelope ||
  Object.keys(envelope).sort().join("|") !==
    "payload|payloadSha256|signature"
) {
  throw new Error("AUTHORIZATION_INVALID");
}

const p = envelope.payload;

const fields = [
  "protocol",
  "authorizationId",
  "onboardingId",
  "subjectId",
  "sourceSessionId",
  "certificate01Id",
  "certificate01Sha256",
  "operatorKeyId",
  "scope",
  "identityEvidenceSha256",
  "expectedEmailDigest",
  "expectedPhoneDigest",
  "lookupKeyId",
  "challengeSha256",
  "authorizedAt",
  "expiresAt"
].sort();

if (
  !p ||
  Object.keys(p).sort().join("|") !==
    fields.join("|") ||
  p.protocol !== PROFILE ||
  p.scope !== "CONTACT_RECONCILIATION"
) {
  throw new Error("PAYLOAD_INVALID");
}

for (const field of fields) {
  if (
    typeof p[field] !== "string" ||
    !p[field] ||
    p[field].length > 160
  ) {
    throw new Error("PAYLOAD_FIELD_INVALID");
  }
}

for (const field of [
  "certificate01Sha256",
  "identityEvidenceSha256",
  "expectedEmailDigest",
  "expectedPhoneDigest",
  "challengeSha256"
]) {
  if (!/^[0-9a-f]{64}$/.test(p[field])) {
    throw new Error("DIGEST_INVALID");
  }
}

for (const field of [
  "authorizationId",
  "onboardingId",
  "subjectId",
  "sourceSessionId",
  "certificate01Id",
  "operatorKeyId",
  "lookupKeyId"
]) {
  if (!/^[A-Za-z0-9._:-]{1,160}$/.test(p[field])) {
    throw new Error("BINDING_INVALID");
  }
}

const start = Date.parse(p.authorizedAt);
const end = Date.parse(p.expiresAt);

if (
  !Number.isFinite(start) ||
  !Number.isFinite(end) ||
  new Date(start).toISOString() !==
    p.authorizedAt ||
  new Date(end).toISOString() !==
    p.expiresAt ||
  start > Date.now() ||
  end <= Date.now() ||
  end <= start ||
  end - start > 900000
) {
  throw new Error("AUTHORIZATION_TIME_INVALID");
}

const publicPem = readFileSync(
  resolve(
    homedir(),
    ".config/hbce/operator-authority/operator-public.pem"
  )
);

const operatorId =
  "HBCE-OPERATOR-" +
  createHash("sha256")
    .update(publicPem)
    .digest("hex")
    .slice(0, 24);

const publicKey =
  createPublicKey(publicPem);

if (
  publicKey.asymmetricKeyType !== "ed25519" ||
  p.operatorKeyId !== operatorId ||
  process.env.HBCE_GATE05_OPERATOR_KEY_ID !==
    operatorId
) {
  throw new Error("OPERATOR_BINDING_INVALID");
}

const bytes = Buffer.from(
  PROFILE + "\n" +
  JSON.stringify(
    Object.fromEntries(
      fields.map(f => [f,p[f]])
    )
  ),
  "utf8"
);

const digest = createHash("sha256")
  .update(bytes)
  .digest("hex");

if (
  digest !== envelope.payloadSha256 ||
  typeof envelope.signature !== "string" ||
  !/^[A-Za-z0-9_-]{86}$/.test(
    envelope.signature
  )
) {
  throw new Error("SIGNATURE_FORMAT_INVALID");
}

const signature = Buffer.from(
  envelope.signature,
  "base64url"
);

if (
  signature.toString("base64url") !==
    envelope.signature ||
  !verify(null,bytes,publicKey,signature)
) {
  throw new Error("SIGNATURE_DENIED");
}

if (
  process.env.HBCE_RECOVERY_REGISTER_APPROVED
    !== "1"
) {
  throw new Error("HUMAN_APPROVAL_REQUIRED");
}

const sql = neon(url);

const result = await sql.transaction(tx => [
  tx.query(`
    SELECT onboarding_id
    FROM hbce_onboardings
    WHERE onboarding_id = $1
      AND subject_id = $2
    FOR UPDATE
  `, [p.onboardingId,p.subjectId]),

  tx.query(`
    SELECT session_id
    FROM hbce_onboarding_sessions
    WHERE session_id = $1
    FOR UPDATE
  `, [p.sourceSessionId]),

  tx.query(`
    INSERT INTO hbce_ipr_recovery_authorizations (
      authorization_id,
      onboarding_id,
      subject_id,
      source_session_id,
      certificate01_id,
      certificate01_sha256,
      operator_key_id,
      authorization_scope,
      identity_evidence_sha256,
      expected_email_digest,
      expected_phone_digest,
      lookup_key_id,
      challenge_sha256,
      payload_sha256,
      signature,
      authorized_at,
      expires_at
    )
    SELECT
      $1::text,$2::text,$3::text,
      $4::text,$5::text,$6::text,
      $7::text,$8::text,$9::text,
      $10::text,$11::text,$12::text,
      $13::text,$14::text,$15::text,
      $16::timestamptz,$17::timestamptz
    WHERE $16::timestamptz <=
      statement_timestamp()
    AND $17::timestamptz >
      statement_timestamp()
    AND EXISTS (
      SELECT 1
      FROM hbce_ipr_v4_certificates c
      JOIN hbce_onboardings o
        ON o.onboarding_id = c.onboarding_id
       AND o.subject_id = c.subject_id
      JOIN hbce_onboarding_sessions s
        ON s.session_id = c.session_id
      WHERE c.certificate_id = $5::text
        AND c.payload_sha256 = $6::text
        AND c.session_id = $4::text
        AND c.onboarding_id = $2::text
        AND c.subject_id = $3::text
        AND c.gate_number = 1
        AND NOT EXISTS (
          SELECT 1
          FROM hbce_ipr_v4_certificates later
          WHERE later.onboarding_id =
                c.onboarding_id
            AND later.subject_id =
                c.subject_id
            AND later.gate_number > 1
        )
        AND NOT EXISTS (
          SELECT 1
          FROM hbce_ipr_recovery_authorizations a
          JOIN hbce_ipr_recovery_consumptions r
            ON r.authorization_id =
               a.authorization_id
          JOIN hbce_onboarding_sessions finalized
            ON finalized.rotated_from_session_id =
               r.recovery_session_id
          WHERE a.onboarding_id =
                c.onboarding_id
            AND a.subject_id = c.subject_id
            AND finalized.issued_state =
                'CONTACT_VERIFIED'
        )
        AND s.issued_state = 'CONTACT_VERIFIED'
        AND o.revocation_state = 'clear'
        AND NOT EXISTS (
          SELECT 1
          FROM hbce_onboarding_session_events e
          WHERE e.session_id = s.session_id
            AND e.event_type IN (
              'SESSION_REVOKED',
              'SESSION_EXPIRED'
            )
        )
    )
    RETURNING authorization_id
  `, [
    p.authorizationId,
    p.onboardingId,
    p.subjectId,
    p.sourceSessionId,
    p.certificate01Id,
    p.certificate01Sha256,
    p.operatorKeyId,
    p.scope,
    p.identityEvidenceSha256,
    p.expectedEmailDigest,
    p.expectedPhoneDigest,
    p.lookupKeyId,
    p.challengeSha256,
    envelope.payloadSha256,
    envelope.signature,
    p.authorizedAt,
    p.expiresAt
  ]),

  tx.query(`
    SELECT 1 / CASE WHEN EXISTS (
      SELECT 1
      FROM hbce_ipr_recovery_authorizations
      WHERE authorization_id = $1
        AND payload_sha256 = $2
        AND expires_at > statement_timestamp()
    ) THEN 1 ELSE 0 END
  `, [
    p.authorizationId,
    envelope.payloadSha256
  ])
]);

if (
  result[2]?.length !== 1 ||
  result[2][0]?.authorization_id !==
    p.authorizationId
) {
  throw new Error("REGISTRATION_DENIED");
}

console.log("RECOVERY_AUTHORIZATION_REGISTERED");
console.log("PAYLOAD_SHA256=" + digest);
