import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes
} from "node:crypto";

import {
  PHOTO3_MAX_BYTES,
  type Photo3Pose
} from "./photo3-validator";

export const PHOTO3_ENVELOPE_PROFILE =
  "HBCE-PHOTO3-AES256-GCM-v2.0";

const MAGIC = Buffer.from("HBCEPHOTO2");

export type Photo3EnvelopeBinding = {
  keyId: string;
  subjectId: string;
  onboardingId: string;
  acquisitionId: string;
  artifactId: string;
  pose: Photo3Pose;
  mimeType: string;
};

function associatedData(
  b: Photo3EnvelopeBinding
): Buffer {
  for (const id of [
    b.keyId,
    b.subjectId,
    b.onboardingId,
    b.acquisitionId,
    b.artifactId
  ]) {
    if (!/^[A-Za-z0-9._:-]{1,160}$/.test(id)) {
      throw new Error("PHOTO3_BINDING_INVALID");
    }
  }

  if (
    !["FRONT", "LEFT", "RIGHT"].includes(b.pose) ||
    !["image/jpeg", "image/png"].includes(b.mimeType)
  ) {
    throw new Error("PHOTO3_BINDING_INVALID");
  }

  return Buffer.from(JSON.stringify({
    profile: PHOTO3_ENVELOPE_PROFILE,
    keyId: b.keyId,
    subjectId: b.subjectId,
    onboardingId: b.onboardingId,
    acquisitionId: b.acquisitionId,
    artifactId: b.artifactId,
    pose: b.pose,
    mimeType: b.mimeType
  }), "utf8");
}

function deriveKey(
  root: Buffer,
  aad: Buffer
): Buffer {
  if (!Buffer.isBuffer(root) || root.length !== 32) {
    throw new Error("PHOTO3_KEY_INVALID");
  }

  return Buffer.from(hkdfSync(
    "sha256",
    root,
    createHash("sha256").update(aad).digest(),
    Buffer.from(PHOTO3_ENVELOPE_PROFILE),
    32
  ));
}

export function sealPhoto3Evidence(
  bytes: Uint8Array,
  binding: Photo3EnvelopeBinding,
  root: Buffer
) {
  if (
    bytes.byteLength < 1 ||
    bytes.byteLength > PHOTO3_MAX_BYTES
  ) {
    throw new Error("PHOTO3_SIZE_INVALID");
  }

  const aad = associatedData(binding);
  const nonce = randomBytes(12);
  const key = deriveKey(root, aad);

  try {
    const cipher = createCipheriv(
      "aes-256-gcm", key, nonce
    );

    cipher.setAAD(aad);

    const encrypted = Buffer.concat([
      cipher.update(bytes),
      cipher.final()
    ]);

    const body = Buffer.concat([
      MAGIC,
      nonce,
      cipher.getAuthTag(),
      encrypted
    ]);

    return {
      body,
      mimeType: "application/octet-stream",
      sizeBytes: body.length,
      sha256: createHash("sha256")
        .update(body)
        .digest("hex")
    };
  } finally {
    key.fill(0);
  }
}

export function openPhoto3Evidence(
  body: Buffer,
  binding: Photo3EnvelopeBinding,
  root: Buffer
): Buffer {
  const offset = MAGIC.length;
  const overhead = offset + 12 + 16;

  if (
    body.length <= overhead ||
    body.length > PHOTO3_MAX_BYTES + overhead ||
    !body.subarray(0, offset).equals(MAGIC)
  ) {
    throw new Error("PHOTO3_ENVELOPE_INVALID");
  }

  const aad = associatedData(binding);
  const key = deriveKey(root, aad);

  let partial: Buffer | undefined;

  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      body.subarray(offset, offset + 12)
    );

    decipher.setAAD(aad);

    decipher.setAuthTag(
      body.subarray(offset + 12, overhead)
    );

    partial = decipher.update(
      body.subarray(overhead)
    );

    return Buffer.concat([
      partial,
      decipher.final()
    ]);

  } finally {
    partial?.fill(0);
    key.fill(0);
  }
}
