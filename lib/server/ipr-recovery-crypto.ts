import "server-only";

import {
  createHash,
  sign,
  verify,
  type KeyObject
} from "node:crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

export const RECOVERY_PROFILE =
  "HBCE-IPR-RECOVERY-AUTHORIZATION-v1" as const;

export type RecoveryPayload = Readonly<{
  protocol: typeof RECOVERY_PROFILE;
  authorizationId: string;
  onboardingId: string;
  subjectId: string;
  sourceSessionId: string;
  certificate01Id: string;
  certificate01Sha256: string;
  operatorKeyId: string;
  scope: "CONTACT_RECONCILIATION";
  identityEvidenceSha256: string;
  expectedEmailDigest: string;
  expectedPhoneDigest: string;
  lookupKeyId: string;
  challengeSha256: string;
  authorizedAt: string;
  expiresAt: string;
}>;

export type SignedRecoveryAuthorization = Readonly<{
  payload: RecoveryPayload;
  payloadSha256: string;
  signature: string;
}>;

const SHA256 = /^[0-9a-f]{64}$/;

const FIELDS = [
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

function isoTime(value: string): number {
  const d = new Date(value);

  if (
    !Number.isFinite(d.getTime()) ||
    d.toISOString() !== value
  ) {
    throw new Error("RECOVERY_TIME_INVALID");
  }

  return d.getTime();
}

function validatePayload(p: RecoveryPayload): void {
  if (
    !p ||
    typeof p !== "object" ||
    Array.isArray(p) ||
    Object.keys(p).sort().join("|") !==
      FIELDS.join("|")
  ) {
    throw new Error("RECOVERY_PAYLOAD_INVALID");
  }

  if (
    p.protocol !== RECOVERY_PROFILE ||
    p.scope !== "CONTACT_RECONCILIATION"
  ) {
    throw new Error("RECOVERY_SCOPE_INVALID");
  }

  for (const id of [
    p.authorizationId,
    p.onboardingId,
    p.subjectId,
    p.sourceSessionId,
    p.certificate01Id,
    p.operatorKeyId,
    p.lookupKeyId
  ]) {
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(id)
    ) {
      throw new Error("RECOVERY_BINDING_INVALID");
    }
  }

  for (const digest of [
    p.certificate01Sha256,
    p.identityEvidenceSha256,
    p.expectedEmailDigest,
    p.expectedPhoneDigest,
    p.challengeSha256
  ]) {
    if (
      typeof digest !== "string" ||
      !SHA256.test(digest)
    ) {
      throw new Error("RECOVERY_DIGEST_INVALID");
    }
  }

  const start = isoTime(p.authorizedAt);
  const end = isoTime(p.expiresAt);

  if (
    end <= start ||
    end - start > 900000
  ) {
    throw new Error("RECOVERY_TTL_INVALID");
  }
}

function signedBytes(
  payload: RecoveryPayload
): Buffer {
  validatePayload(payload);

  return Buffer.from(
    RECOVERY_PROFILE +
    "\n" +
    stableStringify(payload),
    "utf8"
  );
}

export function signRecoveryAuthorization(
  payload: RecoveryPayload,
  privateKey: KeyObject
): SignedRecoveryAuthorization {
  if (
    privateKey.type !== "private" ||
    privateKey.asymmetricKeyType !== "ed25519"
  ) {
    throw new Error("RECOVERY_SIGNING_KEY_INVALID");
  }

  const bytes = signedBytes(payload);

  return {
    payload: Object.freeze({ ...payload }),

    payloadSha256: createHash("sha256")
      .update(bytes)
      .digest("hex"),

    signature: sign(
      null,
      bytes,
      privateKey
    ).toString("base64url")
  };
}

export function verifyRecoveryAuthorization(
  envelope: SignedRecoveryAuthorization,
  publicKey: KeyObject,
  expected: {
    operatorKeyId: string;
    onboardingId: string;
    subjectId: string;
    sourceSessionId: string;
    certificate01Id: string;
    certificate01Sha256: string;
  },
  now: Date
): boolean {
  try {
    if (
      publicKey.type !== "public" ||
      publicKey.asymmetricKeyType !== "ed25519" ||
      !envelope ||
      Object.keys(envelope).sort().join("|") !==
        "payload|payloadSha256|signature" ||
      !SHA256.test(envelope.payloadSha256) ||
      !/^[A-Za-z0-9_-]{86}$/.test(
        envelope.signature
      )
    ) {
      return false;
    }

    const p = envelope.payload;
    const bytes = signedBytes(p);
    const current = now.getTime();

    if (
      !Number.isFinite(current) ||
      current < isoTime(p.authorizedAt) ||
      current >= isoTime(p.expiresAt)
    ) {
      return false;
    }

    if (
      p.operatorKeyId !== expected.operatorKeyId ||
      p.onboardingId !== expected.onboardingId ||
      p.subjectId !== expected.subjectId ||
      p.sourceSessionId !== expected.sourceSessionId ||
      p.certificate01Id !== expected.certificate01Id ||
      p.certificate01Sha256 !==
        expected.certificate01Sha256
    ) {
      return false;
    }

    const digest = createHash("sha256")
      .update(bytes)
      .digest("hex");

    if (digest !== envelope.payloadSha256) {
      return false;
    }

    const signature = Buffer.from(
      envelope.signature,
      "base64url"
    );

    if (
      signature.length !== 64 ||
      signature.toString("base64url") !==
        envelope.signature
    ) {
      return false;
    }

    return verify(
      null,
      bytes,
      publicKey,
      signature
    );

  } catch {
    return false;
  }
}
