import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  verify
} from "node:crypto";

import {
  readFileSync,
  writeFileSync,
  statSync
} from "node:fs";

import { homedir } from "node:os";
import { join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { execFileSync } from "node:child_process";

function fail(code) {
  console.error(code);
  process.exit(1);
}

const base = join(
  homedir(),
  ".config/hbce/operator-authority"
);

const privatePath = join(
  base,
  "operator-private.pem"
);

const publicPath = join(
  base,
  "operator-public.pem"
);

const [mode, requestId, evidencePath, outputPath] =
  process.argv.slice(2);

const url = process.env.DATABASE_URL;

if (
  !url ||
  url !== process.env.HBCE_GATE01_LAB_DATABASE_URL ||
  new URL(url).hostname !==
    "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech"
) {
  fail("EU_LAB_DATABASE_REQUIRED");
}

const sql = neon(url);

if (mode === "list") {
  const rows = await sql.query(`
    SELECT
      r.request_id,
      r.subject_id,
      r.onboarding_id,
      r.requested_at
    FROM hbce_ipr_v4_gate05_requests r
    JOIN hbce_onboardings o
      ON o.onboarding_id = r.onboarding_id
      AND o.subject_id = r.subject_id
    LEFT JOIN hbce_ipr_v4_gate05_decisions d
      ON d.request_id = r.request_id
    WHERE d.request_id IS NULL
      AND o.revocation_state = 'clear'
    ORDER BY r.requested_at
  `);

  console.table(rows);
  console.log("PENDING_REQUESTS:", rows.length);
  process.exit(0);
}

if (!["APPROVE", "REJECT"].includes(mode)) {
  fail("EXPLICIT_HUMAN_DECISION_REQUIRED");
}

if (
  !requestId ||
  !evidencePath ||
  !outputPath
) {
  fail("REQUEST_EVIDENCE_OUTPUT_REQUIRED");
}

const rows = await sql.query(`
  SELECT
    r.request_id,
    r.subject_id,
    r.onboarding_id,
    r.previous_payload_sha256,
    r.policy_sha256,
    r.requested_at
  FROM hbce_ipr_v4_gate05_requests r
  JOIN hbce_onboardings o
    ON o.onboarding_id = r.onboarding_id
    AND o.subject_id = r.subject_id
  LEFT JOIN hbce_ipr_v4_gate05_decisions d
    ON d.request_id = r.request_id
  WHERE r.request_id = $1
    AND r.policy_accepted = true
    AND o.revocation_state = 'clear'
    AND d.request_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM hbce_revocations v
      WHERE v.onboarding_id = r.onboarding_id
        AND v.subject_id = r.subject_id
        AND v.revocation_state <> 'clear'
    )
`, [requestId]);

if (rows.length !== 1) {
  fail("REQUEST_NOT_ELIGIBLE");
}

const row = rows[0];

const policy = JSON.parse(
  readFileSync(
    "lib/ipr-gate05-policy.json",
    "utf8"
  )
);

if (
  row.policy_sha256 !==
    policy.sourceManifestSha256
) {
  fail("POLICY_MISMATCH");
}

const evidence = readFileSync(evidencePath);

if (
  evidence.length < 1 ||
  evidence.length > 10485760
) {
  fail("EVIDENCE_SIZE_INVALID");
}

const evidenceHash = createHash("sha256")
  .update(evidence)
  .digest("hex");

if (
  (statSync(privatePath).mode & 0o077) !== 0
) {
  fail("PRIVATE_KEY_PERMISSIONS_INVALID");
}

const publicKey = createPublicKey(
  readFileSync(publicPath)
);

if (
  publicKey.asymmetricKeyType !== "ed25519"
) {
  fail("OPERATOR_KEY_INVALID");
}

const operatorKeyId =
  process.env.HBCE_GATE05_OPERATOR_KEY_ID;

if (!operatorKeyId) {
  fail("OPERATOR_KEY_ID_REQUIRED");
}

console.log("=== HUMAN DECISION REVIEW ===");

console.log({
  requestId,
  subjectId: row.subject_id,
  onboardingId: row.onboarding_id,
  identityEvidenceSha256: evidenceHash,
  decision: mode
});

const confirmation = execFileSync(
  "bash",
  [
    "-c",
    'read -r -p "Conferma decisione (APPROVE/REJECT): " a </dev/tty; printf "%s" "$a"'
  ],
  {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "inherit"]
  }
);

if (confirmation !== mode) {
  fail("HUMAN_DECISION_CANCELLED");
}

const decidedAt = new Date().toISOString();

if (
  Date.parse(decidedAt) <
    Date.parse(row.requested_at)
) {
  fail("TIME_ORDER_INVALID");
}

const payload = {
  protocol: "HBCE-IPR-HUMAN-DECISION-v1",
  decisionId: `decision_${randomUUID()}`,
  requestId,
  onboardingId: row.onboarding_id,
  subjectId: row.subject_id,
  operatorKeyId,
  previousPayloadSha256:
    row.previous_payload_sha256,
  policySha256: row.policy_sha256,
  identityEvidenceSha256: evidenceHash,
  decision: mode,
  identityVerified: mode === "APPROVE",
  decidedAt
};

const canonical = Object.fromEntries(
  Object.keys(payload)
    .sort()
    .map(key => [key, payload[key]])
);

const bytes = Buffer.from(
  "HBCE-IPR-HUMAN-DECISION-v1\n" +
  JSON.stringify(canonical),
  "utf8"
);

const passphrase = execFileSync(
  "bash",
  [
    "-c",
    'read -rs -p "Passphrase operatore: " p </dev/tty; printf "\\n" >/dev/tty; printf "%s" "$p"'
  ],
  {
    encoding: "buffer",
    stdio: ["inherit", "pipe", "inherit"]
  }
);

let privateKey;

try {
  privateKey = createPrivateKey({
    key: readFileSync(privatePath),
    passphrase
  });
} finally {
  passphrase.fill(0);
}

const signature = sign(
  null,
  bytes,
  privateKey
);

if (!verify(
  null,
  bytes,
  publicKey,
  signature
)) {
  fail("SIGNATURE_SELF_CHECK_FAILED");
}

const decision = {
  payload,
  payloadSha256: createHash("sha256")
    .update(bytes)
    .digest("hex"),
  signature: signature.toString("base64url")
};

writeFileSync(
  outputPath,
  JSON.stringify(decision, null, 2),
  {
    mode: 0o600,
    flag: "wx"
  }
);

console.log("SIGNED_DECISION_CREATED");
console.log("PAYLOAD_SHA256:", decision.payloadSha256);
console.log("OUTPUT:", outputPath);
console.log("RUNTIME_ACTIVATION: FALSE");
