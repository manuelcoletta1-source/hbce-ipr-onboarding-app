import "server-only";

import {
  resolveProductionGate01Authority
} from "./ipr-production-gate01-authority";

import {
  createCipheriv,
  createHash,
  randomBytes
} from "node:crypto";

export async function sealDocument(
  file: File,
  binding: {
    onboardingId: string;
    subjectId: string;
    acquisitionId: string;
    artifactId: string;
    gate: 2 | 3;
    side: "FRONT" | "BACK";
  }
) {
  const secret = process.env.VERCEL_ENV === "production"
      ? resolveProductionGate01Authority().custodyKeyHex
      : process.env.HBCE_GATE01_CUSTODY_KEY;

  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) {
    throw new Error("CUSTODY_KEY_REQUIRED");
  }

  if (
    !["image/jpeg", "image/png"].includes(file.type) ||
    file.size < 16 ||
    file.size > 2000000
  ) {
    throw new Error("DOCUMENT_FILE_INVALID");
  }

  const raw = Buffer.from(await file.arrayBuffer());
  const key = Buffer.from(secret, "hex");

  try {
    const jpeg =
      raw[0] === 255 &&
      raw[1] === 216 &&
      raw[2] === 255;

    const png = raw.subarray(0, 8).equals(
      Buffer.from([137,80,78,71,13,10,26,10])
    );

    if (
      (file.type === "image/jpeg" && !jpeg) ||
      (file.type === "image/png" && !png)
    ) {
      throw new Error("DOCUMENT_CONTENT_INVALID");
    }

    const nonce = randomBytes(12);

    const aad = Buffer.from(JSON.stringify({
      profile: "HBCE-DOCUMENT-AES256-GCM-v1",
      keyId: process.env.VERCEL_ENV === "production"
        ? resolveProductionGate01Authority().custodyKeyId
        : "HBCE-V4-PREVIEW-CUSTODY-01",
      ...binding,
      mimeType: file.type
    }));

    const cipher = createCipheriv(
      "aes-256-gcm", key, nonce
    );

    cipher.setAAD(aad);

    const ciphertext = Buffer.concat([
      cipher.update(raw),
      cipher.final()
    ]);

    const header = Buffer.alloc(4);
    header.writeUInt32BE(aad.length);

    const body = Buffer.concat([
      Buffer.from("HBCE-DOC1"),
      header,
      aad,
      nonce,
      cipher.getAuthTag(),
      ciphertext
    ]);

    if (body.length > 2097152) {
      throw new Error("ENVELOPE_TOO_LARGE");
    }

    return {
      body,
      sha256: createHash("sha256")
        .update(body)
        .digest("hex"),
      sizeBytes: body.length,
      mimeType: "application/octet-stream"
    };

  } finally {
    raw.fill(0);
    key.fill(0);
  }
}
