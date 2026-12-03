import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes
} from "node:crypto";

import {
  evaluateIdentityIntake
} from "@/lib/ipr-identity-intake-contract";

import {
  parseStrictIntakeJson
} from "@/lib/ipr-strict-intake-json";

export const IDENTITY_ENVELOPE_VERSION =
  "HBCE-IPR-PRIVATE-ENVELOPE-1.1" as const;

export const IDENTITY_ENVELOPE_PURPOSE =
  "HBCE-IPR-IDENTITY-DECLARATION-CUSTODY" as const;

export const IDENTITY_ENVELOPE_CONTRACT =
  "HBCE-IPR-INTAKE-001:0.1" as const;

export type IdentityEnvelopeBinding = {
  readonly subjectId: string;
  readonly onboardingId: string;
  readonly sessionId: string;
  readonly requestId: string;
  readonly recordId: string;
  readonly keyId: string;
};

export type IdentityPrivateEnvelope = {
  readonly version: typeof IDENTITY_ENVELOPE_VERSION;
  readonly algorithm: "AES-256-GCM";
  readonly nonce: string;
  readonly ciphertext: string;
  readonly tag: string;
  readonly ciphertextSha256: string;
};

function validIdentifier(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 160 &&
    !/[^A-Za-z0-9._:-]/.test(value)
  );
}

function assertKey(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("INVALID_ENCRYPTION_KEY");
  }
}

function aad(binding: IdentityEnvelopeBinding): Buffer {
  const values = [
    binding.subjectId,
    binding.onboardingId,
    binding.sessionId,
    binding.requestId,
    binding.recordId,
    binding.keyId
  ];

  if (!values.every(validIdentifier)) {
    throw new Error("INVALID_PRIVATE_BINDING");
  }

  return Buffer.from(
    JSON.stringify([
      IDENTITY_ENVELOPE_VERSION,
      "AES-256-GCM",
      IDENTITY_ENVELOPE_PURPOSE,
      IDENTITY_ENVELOPE_CONTRACT,
      ...values
    ]),
    "utf8"
  );
}

function digest(bytes: Buffer): string {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

function decode(value: unknown): Buffer {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 12000 ||
    /[^A-Za-z0-9_-]/.test(value)
  ) {
    throw new Error("INVALID_PRIVATE_ENCODING");
  }

  const bytes = Buffer.from(value, "base64url");

  if (bytes.toString("base64url") !== value) {
    throw new Error("INVALID_PRIVATE_ENCODING");
  }

  return bytes;
}

function validateDeclaration(
  raw: string,
  serverDate: string
) {
  if (
    typeof raw !== "string" ||
    Buffer.byteLength(raw, "utf8") > 8192
  ) {
    throw new Error("INVALID_PRIVATE_DECLARATION");
  }

  const input = parseStrictIntakeJson(raw);

  if (!evaluateIdentityIntake(input, serverDate).valid) {
    throw new Error("INVALID_PRIVATE_DECLARATION");
  }

  return input;
}

export function sealIdentityDeclaration(
  raw: string,
  binding: IdentityEnvelopeBinding,
  key: Buffer,
  serverDate: string
): IdentityPrivateEnvelope {
  assertKey(key);

  const associatedData = aad(binding);

  validateDeclaration(raw, serverDate);

  const plaintext = Buffer.from(raw, "utf8");

  try {
    const nonce = randomBytes(12);

    const cipher = createCipheriv(
      "aes-256-gcm",
      key,
      nonce,
      { authTagLength: 16 }
    );

    cipher.setAAD(associatedData);

    const ciphertext = Buffer.concat([
      cipher.update(plaintext),
      cipher.final()
    ]);

    return Object.freeze({
      version: IDENTITY_ENVELOPE_VERSION,
      algorithm: "AES-256-GCM",
      nonce: nonce.toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url"),
      ciphertextSha256: digest(ciphertext)
    });
  } finally {
    plaintext.fill(0);
  }
}

export function openIdentityDeclaration(
  envelope: IdentityPrivateEnvelope,
  binding: IdentityEnvelopeBinding,
  key: Buffer,
  serverDate: string
): Record<string, string> {
  assertKey(key);

  const associatedData = aad(binding);

  let plaintext: Buffer | undefined;
  let partial: Buffer | undefined;
  let final: Buffer | undefined;

  try {
    if (
      envelope.version !== IDENTITY_ENVELOPE_VERSION ||
      envelope.algorithm !== "AES-256-GCM"
    ) {
      throw new Error("INVALID_PRIVATE_PROFILE");
    }

    const nonce = decode(envelope.nonce);
    const ciphertext = decode(envelope.ciphertext);
    const tag = decode(envelope.tag);

    if (
      nonce.length !== 12 ||
      tag.length !== 16 ||
      ciphertext.length > 8192 ||
      digest(ciphertext) !== envelope.ciphertextSha256
    ) {
      throw new Error("INVALID_PRIVATE_ENVELOPE");
    }

    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      nonce,
      { authTagLength: 16 }
    );

    decipher.setAAD(associatedData);
    decipher.setAuthTag(tag);

    partial = decipher.update(ciphertext);
    final = decipher.final();

    plaintext = Buffer.concat([partial, final]);

    const raw = new TextDecoder(
      "utf-8",
      { fatal: true }
    ).decode(plaintext);

    return validateDeclaration(raw, serverDate);

  } catch {
    throw new Error("PRIVATE_ENVELOPE_REJECTED");
  } finally {
    partial?.fill(0);
    final?.fill(0);
    plaintext?.fill(0);
  }
}
