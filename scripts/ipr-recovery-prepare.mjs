import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  statSync
} from "node:fs";

import { homedir } from "node:os";
import { resolve } from "node:path";
import { neon } from "@neondatabase/serverless";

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

const dir = resolve(
  homedir(),
  ".config/hbce/ipr-6gate-lab"
);

const evidencePath = process.argv[2];

if (!evidencePath) {
  throw new Error("VERIFIED_EVIDENCE_REQUIRED");
}

const evidenceStat = statSync(evidencePath);

if (
  !evidenceStat.isFile() ||
  evidenceStat.size < 1 ||
  evidenceStat.size > 10485760
) {
  throw new Error("EVIDENCE_SIZE_INVALID");
}

if (
  process.env.HBCE_EVIDENCE_REVIEW_APPROVED !== "1"
) {
  throw new Error("HUMAN_EVIDENCE_REVIEW_REQUIRED");
}

const evidence = readFileSync(evidencePath);

const evidenceSha256 = createHash("sha256")
  .update(evidence)
  .digest("hex");

evidence.fill(0);

const input = readFileSync(0, "utf8")
  .split("\n");

const email = input[0]?.trim().toLowerCase();
const phone = input[1]?.trim();

if (
  !email ||
  email.length > 254 ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  /[\u0000-\u001f\u007f]/.test(email) ||
  !/^\+[1-9]\d{7,14}$/.test(phone ?? "")
) {
  throw new Error("CONTACT_FORMAT_INVALID");
}

const sql = neon(url);

const rows = await sql`
SELECT
  c.certificate_id,
  c.payload_sha256,
  c.subject_id,
  c.onboarding_id,
  c.session_id,
  p.phone_key_digest
FROM hbce_ipr_v4_certificates c
JOIN hbce_onboardings o
  ON o.onboarding_id = c.onboarding_id
 AND o.subject_id = c.subject_id
JOIN hbce_onboarding_sessions s
  ON s.session_id = c.session_id
 AND s.onboarding_id = c.onboarding_id
 AND s.subject_id = c.subject_id
JOIN hbce_onboarding_sessions previous
  ON previous.session_id =
     s.rotated_from_session_id
 AND previous.onboarding_id =
     c.onboarding_id
 AND previous.subject_id =
     c.subject_id
JOIN hbce_phone_challenge_usage p
  ON p.session_id = previous.session_id
WHERE c.gate_number = 1
  AND c.payload_sha256 =
    'a86e72ba871c3fe40228d0e8ed05d8990bbf0d1f4be6c8c63a94e7a64ad87273'
  AND o.revocation_state = 'clear'
  AND s.issued_state = 'CONTACT_VERIFIED'
  AND p.consumed_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM hbce_ipr_v4_certificates later
    WHERE later.onboarding_id =
          c.onboarding_id
      AND later.subject_id =
          c.subject_id
      AND later.gate_number > 1
  )
`;

if (rows.length !== 1) {
  throw new Error("RECOVERY_POSITION_DENIED");
}

const row = rows[0];

const historicalSecret = readFileSync(
  resolve(dir, "phone-rate-limit.secret"),
  "utf8"
).trim();

if (
  historicalSecret.length < 32 ||
  historicalSecret.includes("\0")
) {
  throw new Error("HISTORICAL_SECRET_INVALID");
}

const historicalPhoneDigest =
  createHmac("sha256", historicalSecret)
    .update(
      "HBCE_PHONE_RATE_LIMIT_KEY_V1\n" +
      phone
    )
    .digest("hex");

if (
  !/^[0-9a-f]{64}$/.test(
    row.phone_key_digest ?? ""
  ) ||
  !timingSafeEqual(
    Buffer.from(historicalPhoneDigest, "hex"),
    Buffer.from(row.phone_key_digest, "hex")
  )
) {
  throw new Error("HISTORICAL_PHONE_DENIED");
}

console.log("HISTORICAL_PHONE_BINDING_PASS");

const lookupSecret = readFileSync(
  resolve(dir, "contact-lookup.secret"),
  "utf8"
).trim();

if (!/^[0-9a-f]{64}$/.test(lookupSecret)) {
  throw new Error("LOOKUP_KEY_INVALID");
}

const lookupKeyId =
  "HBCE-CONTACT-LOOKUP-PREVIEW-01";

const operatorKeyId =
  process.env.HBCE_GATE05_OPERATOR_KEY_ID;

if (
  !operatorKeyId ||
  !/^[A-Za-z0-9._:-]{1,160}$/.test(operatorKeyId)
) {
  throw new Error("OPERATOR_BINDING_INVALID");
}

function contactDigest(channel, contact) {
  const data = {
    domain: "HBCE-CONTACT-LOOKUP-v1",
    lookupKeyId,
    channel,
    subjectId: row.subject_id,
    onboardingId: row.onboarding_id,
    contact
  };

  const canonical = JSON.stringify(
    Object.fromEntries(
      Object.keys(data).sort()
        .map(k => [k, data[k]])
    )
  );

  return createHmac(
    "sha256",
    Buffer.from(lookupSecret, "hex")
  )
    .update(canonical, "utf8")
    .digest("hex");
}

const challenge =
  randomBytes(32).toString("base64url");

const authorizationId =
  "recovery_" + randomUUID();

const now = new Date();

const payload = {
  protocol: "HBCE-IPR-RECOVERY-AUTHORIZATION-v1",
  authorizationId,
  onboardingId: row.onboarding_id,
  subjectId: row.subject_id,
  sourceSessionId: row.session_id,
  certificate01Id: row.certificate_id,
  certificate01Sha256: row.payload_sha256,
  operatorKeyId,
  scope: "CONTACT_RECONCILIATION",
  identityEvidenceSha256: evidenceSha256,
  expectedEmailDigest:
    contactDigest("EMAIL", email),
  expectedPhoneDigest:
    contactDigest("PHONE", phone),
  lookupKeyId,
  challengeSha256:
    createHash("sha256")
      .update(challenge, "utf8")
      .digest("hex"),
  authorizedAt: now.toISOString(),
  expiresAt:
    new Date(
      now.getTime() + 900000
    ).toISOString()
};

const out = resolve(
  dir,
  "recovery",
  authorizationId
);

mkdirSync(out, {
  mode: 0o700
});

writeFileSync(
  resolve(out, "payload.json"),
  JSON.stringify(payload, null, 2) + "\n",
  {
    mode: 0o600,
    flag: "wx"
  }
);

writeFileSync(
  resolve(out, "challenge.secret"),
  challenge,
  {
    mode: 0o600,
    flag: "wx"
  }
);

console.log("EMAIL_RECONCILIATION_PROPOSED");
console.log("FRESH_OTP_REQUIRED");
console.log("RECOVERY_PAYLOAD_PREPARED");
console.log("PRIVATE_WORKSPACE:", out);
console.log("EXPIRES_AT:", payload.expiresAt);
console.log("AUTHORIZATION_NOT_SIGNED");
