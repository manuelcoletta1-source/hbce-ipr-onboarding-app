import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify
} from "node:crypto";

import {
  readFileSync,
  writeFileSync
} from "node:fs";

import {
  resolve
} from "node:path";

import {
  homedir
} from "node:os";

const PROFILE =
  "HBCE-IPR-RECOVERY-AUTHORIZATION-v1";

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

const [
  payloadPath,
  outputPath
] = process.argv.slice(2);

if (!payloadPath || !outputPath) {
  throw new Error(
    "USAGE: payload.json signed-output.json"
  );
}

const payload = JSON.parse(
  readFileSync(payloadPath, "utf8")
);

if (
  !payload ||
  typeof payload !== "object" ||
  Array.isArray(payload) ||
  Object.keys(payload).sort().join("|") !==
    fields.join("|")
) {
  throw new Error("RECOVERY_PAYLOAD_INVALID");
}

if (
  payload.protocol !== PROFILE ||
  payload.scope !== "CONTACT_RECONCILIATION"
) {
  throw new Error("RECOVERY_SCOPE_INVALID");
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
  if (
    typeof payload[field] !== "string" ||
    !/^[A-Za-z0-9._:-]{1,160}$/.test(
      payload[field]
    )
  ) {
    throw new Error("RECOVERY_BINDING_INVALID");
  }
}

for (const field of [
  "certificate01Sha256",
  "identityEvidenceSha256",
  "expectedEmailDigest",
  "expectedPhoneDigest",
  "challengeSha256"
]) {
  if (
    typeof payload[field] !== "string" ||
    !/^[0-9a-f]{64}$/.test(payload[field])
  ) {
    throw new Error("RECOVERY_DIGEST_INVALID");
  }
}

const start = Date.parse(payload.authorizedAt);
const end = Date.parse(payload.expiresAt);

if (
  !Number.isFinite(start) ||
  !Number.isFinite(end) ||
  new Date(start).toISOString() !==
    payload.authorizedAt ||
  new Date(end).toISOString() !==
    payload.expiresAt ||
  start > Date.now() ||
  end <= Date.now() ||
  end <= start ||
  end - start > 900000
) {
  throw new Error("RECOVERY_TIME_INVALID");
}

const dir = resolve(
  homedir(),
  ".config/hbce/operator-authority"
);

const publicPem = readFileSync(
  resolve(dir, "operator-public.pem")
);

const publicKey = createPublicKey(publicPem);

const publicDigest = createHash("sha256")
  .update(publicPem)
  .digest("hex");

const expectedKeyId =
  "HBCE-OPERATOR-" +
  publicDigest.slice(0, 24);

if (
  payload.operatorKeyId !== expectedKeyId ||
  publicKey.asymmetricKeyType !== "ed25519"
) {
  throw new Error("OPERATOR_BINDING_INVALID");
}

const canonical = JSON.stringify(
  Object.fromEntries(
    fields.map(field => [
      field,
      payload[field]
    ])
  )
);

const bytes = Buffer.from(
  PROFILE + "\n" + canonical,
  "utf8"
);

if (process.env.HBCE_RECOVERY_SIGN_APPROVED !== "1") {
  throw new Error("HUMAN_APPROVAL_REQUIRED");
}

const passphrase = readFileSync(0);

let privateKey;

try {
  privateKey = createPrivateKey({
    key: readFileSync(
      resolve(dir, "operator-private.pem")
    ),
    passphrase
  });
} finally {
  passphrase.fill(0);
}

if (
  privateKey.asymmetricKeyType !== "ed25519"
) {
  throw new Error("OPERATOR_KEY_INVALID");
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
  throw new Error("SIGNATURE_SELF_CHECK_FAILED");
}

if (Date.now() >= end) {
  throw new Error("RECOVERY_AUTHORIZATION_EXPIRED");
}

const envelope = {
  payload,
  payloadSha256: createHash("sha256")
    .update(bytes)
    .digest("hex"),
  signature: signature.toString("base64url")
};

writeFileSync(
  outputPath,
  JSON.stringify(envelope, null, 2) + "\n",
  {
    mode: 0o600,
    flag: "wx"
  }
);

console.log("RECOVERY_SIGNATURE_SELF_CHECK_PASS");
console.log(
  "PAYLOAD_SHA256=" + envelope.payloadSha256
);
console.log("SIGNED_AUTHORIZATION_CREATED");
