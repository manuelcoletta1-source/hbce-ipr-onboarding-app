import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
  createHash,
  createHmac,
  randomBytes
} from "node:crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

export const CONTACT_CRYPTO_PROFILE =
  "HBCE-CONTACT-AES256-GCM-v1" as const;

export type ContactChannel = "EMAIL" | "PHONE";

export type ContactBinding = Readonly<{
  contactRecordId: string;
  subjectId: string;
  onboardingId: string;
  sessionId: string;
  eventId: string;
  channel: ContactChannel;
  verificationEvidenceSha256: string;
  verifiedAt: string;
}>;

function readKey(name: string): Buffer {
  const value = process.env[name];

  if (!value || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error("CONTACT_KEY_UNAVAILABLE");
  }

  return Buffer.from(value, "hex");
}

function readKeyId(name: string): string {
  const value = process.env[name];

  if (
    !value ||
    !/^[A-Za-z0-9._:-]{1,160}$/.test(value)
  ) {
    throw new Error("CONTACT_KEY_ID_INVALID");
  }

  return value;
}

function assertValidContact(contact: string, binding: ContactBinding): void {
  if (
    binding.channel !== "EMAIL" &&
    binding.channel !== "PHONE"
  ) {
    throw new Error("CONTACT_CHANNEL_INVALID");
  }

  if (
    typeof contact !== "string" ||
    contact !== contact.trim() ||
    !contact ||
    contact.length > 254 ||
    /[\u0000-\u001f\u007f]/.test(contact)
  ) {
    throw new Error("CONTACT_INVALID");
  }

  if (
    binding.channel === "PHONE" &&
    !/^\+[1-9]\d{7,14}$/.test(contact)
  ) {
    throw new Error("CONTACT_PHONE_INVALID");
  }

  if (
    binding.channel === "EMAIL" &&
    (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ||
      contact !== contact.toLowerCase()
    )
  ) {
    throw new Error("CONTACT_EMAIL_INVALID");
  }

}

export function sealVerifiedContact(
  contact: string,
  binding: ContactBinding
) {
  assertValidContact(contact, binding);

  for (const id of [
    binding.contactRecordId,
    binding.subjectId,
    binding.onboardingId,
    binding.sessionId,
    binding.eventId
  ]) {
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(id)
    ) {
      throw new Error("CONTACT_BINDING_INVALID");
    }
  }

  if (!/^[0-9a-f]{64}$/.test(
    binding.verificationEvidenceSha256
  )) {
    throw new Error("CONTACT_EVIDENCE_INVALID");
  }

  const verifiedAt = new Date(binding.verifiedAt);

  if (
    !Number.isFinite(verifiedAt.getTime()) ||
    verifiedAt.toISOString() !== binding.verifiedAt
  ) {
    throw new Error("CONTACT_TIME_INVALID");
  }

  const keyId =
    readKeyId("HBCE_CONTACT_CUSTODY_KEY_ID");

  const lookupKeyId =
    readKeyId("HBCE_CONTACT_LOOKUP_KEY_ID");

  const custodyKey =
    readKey("HBCE_CONTACT_CUSTODY_KEY");

  let lookupKey: Buffer | undefined;

  const plaintext = Buffer.from(contact, "utf8");

  try {
    lookupKey =
      readKey("HBCE_CONTACT_LOOKUP_KEY");

    if (
      custodyKey.equals(lookupKey) ||
      keyId === lookupKeyId
    ) {
      throw new Error("CONTACT_KEY_SEPARATION_FAILED");
    }

    const aad = stableStringify({
      profile: CONTACT_CRYPTO_PROFILE,
      keyId,
      ...binding
    });

    const nonce = randomBytes(12);

    const cipher = createCipheriv(
      "aes-256-gcm",
      custodyKey,
      nonce
    );

    cipher.setAAD(Buffer.from(aad, "utf8"));

    const ciphertext = Buffer.concat([
      cipher.update(plaintext),
      cipher.final()
    ]);

    const encryptedEnvelope = stableStringify({
      profile: CONTACT_CRYPTO_PROFILE,
      keyId,
      aad,
      nonce: nonce.toString("base64url"),
      authTag: cipher.getAuthTag().toString("base64url"),
      ciphertext: ciphertext.toString("base64url")
    });

    const envelopeSha256 = createHash("sha256")
      .update(encryptedEnvelope, "utf8")
      .digest("hex");

    const lookupDigest = createHmac(
      "sha256", lookupKey
    ).update(
      stableStringify({
        domain: "HBCE-CONTACT-LOOKUP-v1",
        lookupKeyId,
        channel: binding.channel,
        subjectId: binding.subjectId,
        onboardingId: binding.onboardingId,
        contact
      }),
      "utf8"
    ).digest("hex");

    return {
      cryptoProfile: CONTACT_CRYPTO_PROFILE,
      keyId,
      lookupKeyId,
      lookupDigest,
      encryptedEnvelope,
      envelopeSha256
    };

  } finally {
    plaintext.fill(0);
    custodyKey.fill(0);
    lookupKey?.fill(0);
  }
}


function decodeContactComponent(value: unknown, min: number, max: number): Buffer {
  if (typeof value !== "string" || value.length > Math.ceil(max * 4 / 3) ||
      !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("CONTACT_COMPONENT_INVALID");
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < min || bytes.length > max || bytes.toString("base64url") !== value) {
    throw new Error("CONTACT_COMPONENT_INVALID");
  }
  return bytes;
}

// Current configured key pair only. No plaintext is returned or logged.
// This authenticates local custody, not OTP provenance or a CCL signature.
export function authenticateSealedContact(
  binding: ContactBinding,
  sealed: ReturnType<typeof sealVerifiedContact>
): boolean {
  let custodyKey: Buffer | undefined;
  let lookupKey: Buffer | undefined;
  let chunk: Buffer | undefined;
  let tail: Buffer | undefined;
  let plaintext: Buffer | undefined;
  try {
    const keyId = readKeyId("HBCE_CONTACT_CUSTODY_KEY_ID");
    const lookupKeyId = readKeyId("HBCE_CONTACT_LOOKUP_KEY_ID");
    if (sealed.cryptoProfile !== CONTACT_CRYPTO_PROFILE ||
        sealed.keyId !== keyId || sealed.lookupKeyId !== lookupKeyId || keyId === lookupKeyId ||
        !/^[0-9a-f]{64}$/.test(sealed.envelopeSha256) ||
        !/^[0-9a-f]{64}$/.test(sealed.lookupDigest) ||
        typeof sealed.encryptedEnvelope !== "string" ||
        Buffer.byteLength(sealed.encryptedEnvelope, "utf8") > 16384) return false;
    if (createHash("sha256").update(sealed.encryptedEnvelope, "utf8").digest("hex") !== sealed.envelopeSha256) return false;
    const parsed: unknown = JSON.parse(sealed.encryptedEnvelope);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    const e = parsed as Record<string, unknown>;
    const aad = stableStringify({profile: CONTACT_CRYPTO_PROFILE, keyId, ...binding});
    if (e.profile !== CONTACT_CRYPTO_PROFILE || e.keyId !== keyId || e.aad !== aad ||
        sealed.encryptedEnvelope !== stableStringify({profile:e.profile,keyId:e.keyId,aad:e.aad,nonce:e.nonce,authTag:e.authTag,ciphertext:e.ciphertext})) return false;
    const nonce = decodeContactComponent(e.nonce, 12, 12);
    const tag = decodeContactComponent(e.authTag, 16, 16);
    const ciphertext = decodeContactComponent(e.ciphertext, 1, 1024);
    custodyKey = readKey("HBCE_CONTACT_CUSTODY_KEY");
    lookupKey = readKey("HBCE_CONTACT_LOOKUP_KEY");
    if (custodyKey.equals(lookupKey)) return false;
    const decipher = createDecipheriv("aes-256-gcm", custodyKey, nonce, {authTagLength:16});
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    chunk = decipher.update(ciphertext);
    tail = decipher.final();
    plaintext = Buffer.concat([chunk, tail]);
    const contact = new TextDecoder("utf-8", {fatal:true,ignoreBOM:true}).decode(plaintext);
    assertValidContact(contact, binding);
    const expected = createHmac("sha256", lookupKey).update(stableStringify({
      domain:"HBCE-CONTACT-LOOKUP-v1",lookupKeyId,channel:binding.channel,
      subjectId:binding.subjectId,onboardingId:binding.onboardingId,contact
    }), "utf8").digest();
    return timingSafeEqual(expected, Buffer.from(sealed.lookupDigest,"hex"));
  } catch { return false; }
  finally {
    plaintext?.fill(0); chunk?.fill(0); tail?.fill(0);
    custodyKey?.fill(0); lookupKey?.fill(0);
  }
}
