import "server-only";

import {
  resolveProductionGate01Authority
} from "./ipr-production-gate01-authority";

import {
  createCipheriv,
  createHash,
  randomBytes
} from "node:crypto";

export function sealDocumentDeclaration(
  declaration: Record<string, string>,
  binding: {
    subjectId: string;
    onboardingId: string;
    acquisitionId: string;
    gate: 2 | 3;
  }
) {
  const secret =
    process.env.VERCEL_ENV === "production"
      ? resolveProductionGate01Authority().custodyKeyHex
      : process.env.HBCE_GATE01_CUSTODY_KEY;

  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) {
    throw new Error("CUSTODY_KEY_REQUIRED");
  }

  const key = Buffer.from(secret, "hex");
  const nonce = randomBytes(12);

  const aad = JSON.stringify({
    profile: "HBCE-DOCUMENT-DECLARATION-v1",
    keyId: process.env.VERCEL_ENV === "production"
        ? resolveProductionGate01Authority().custodyKeyId
        : "HBCE-V4-PREVIEW-CUSTODY-01",
    ...binding
  });

  const raw = Buffer.from(
    JSON.stringify(declaration),
    "utf8"
  );

  try {
    const cipher = createCipheriv(
      "aes-256-gcm", key, nonce
    );

    cipher.setAAD(Buffer.from(aad));

    const encrypted = Buffer.concat([
      cipher.update(raw),
      cipher.final()
    ]);

    const envelope = JSON.stringify({
      aad,
      nonce: nonce.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: encrypted.toString("base64")
    });

    return {
      envelope,
      sha256: createHash("sha256")
        .update(envelope, "utf8")
        .digest("hex")
    };
  } finally {
    raw.fill(0);
    key.fill(0);
  }
}
