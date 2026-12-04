import "server-only";

import {
  createCipheriv,
  createHash,
  randomBytes
} from "node:crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

import {
  parseGate01Registration
} from "./ipr-gate01-issuance";

export type Gate01EnvelopeBinding = Readonly<{
  registrationId: string;
  subjectId: string;
  onboardingId: string;
  sessionId: string;
  keyId: string;
}>;

export function sealGate01Registration(
  input: unknown,
  binding: Gate01EnvelopeBinding,
  key: Buffer
) {
  if (
    !Buffer.isBuffer(key) ||
    key.length !== 32
  ) {
    throw new Error("GATE01_KEY_INVALID");
  }

  for (const id of Object.values(binding)) {
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(id)
    ) {
      throw new Error("GATE01_BINDING_INVALID");
    }
  }

  const registration =
    parseGate01Registration(input);

  const version =
    "HBCE-GATE01-ENVELOPE-v1";

  const aad = Buffer.from(
    stableStringify({
      version,
      ...binding
    }),
    "utf8"
  );

  const nonce = randomBytes(12);

  const plaintext = Buffer.from(
    stableStringify(registration),
    "utf8"
  );

  try {
    const cipher = createCipheriv(
      "aes-256-gcm",
      key,
      nonce
    );

    cipher.setAAD(aad);

    const ciphertext = Buffer.concat([
      cipher.update(plaintext),
      cipher.final()
    ]);

    const envelope = {
      version,
      algorithm: "AES-256-GCM" as const,
      nonce: nonce.toString("base64url"),
      ciphertext:
        ciphertext.toString("base64url"),
      authTag:
        cipher.getAuthTag().toString("base64url")
    };

    const evidenceSha256 =
      createHash("sha256")
        .update(
          stableStringify({
            binding,
            envelope
          }),
          "utf8"
        )
        .digest("hex");

    return {
      ...envelope,
      evidenceSha256
    };

  } finally {
    plaintext.fill(0);
  }
}
