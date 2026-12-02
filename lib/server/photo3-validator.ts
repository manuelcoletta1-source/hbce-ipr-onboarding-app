import { createHash } from "node:crypto";

export const PHOTO3_MAX_BYTES = 1024 * 1024;

export const PHOTO3_POSES = [
  "FRONT",
  "LEFT",
  "RIGHT"
] as const;

export type Photo3Pose = typeof PHOTO3_POSES[number];

export type Photo3Input = {
  pose: Photo3Pose;
  mimeType: string;
  bytes: Uint8Array;
};

function detectMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  ) {
    return "image/jpeg";
  }

  const pngSignature = [
    137, 80, 78, 71, 13, 10, 26, 10
  ];

  if (
    bytes.length >= 8 &&
    pngSignature.every(
      (value, index) => bytes[index] === value
    )
  ) {
    return "image/png";
  }

  return null;
}

export function validatePhoto3(
  photos: readonly Photo3Input[],
  consent: boolean
) {
  if (consent !== true) {
    throw new Error("PHOTO3_CONSENT_REQUIRED");
  }

  if (photos.length !== 3) {
    throw new Error("PHOTO3_COUNT_INVALID");
  }

  const poses = new Set<string>();
  const hashes = new Set<string>();

  const evidence = photos.map((photo) => {
    if (
      !PHOTO3_POSES.includes(photo.pose) ||
      poses.has(photo.pose)
    ) {
      throw new Error("PHOTO3_POSE_INVALID");
    }

    poses.add(photo.pose);

    if (
      !(photo.bytes instanceof Uint8Array) ||
      photo.bytes.length === 0 ||
      photo.bytes.length > PHOTO3_MAX_BYTES
    ) {
      throw new Error("PHOTO3_SIZE_INVALID");
    }

    const detectedMime = detectMime(photo.bytes);

    if (
      detectedMime === null ||
      detectedMime !== photo.mimeType
    ) {
      throw new Error("PHOTO3_FORMAT_INVALID");
    }

    const sha256 = createHash("sha256")
      .update(photo.bytes)
      .digest("hex");

    if (hashes.has(sha256)) {
      throw new Error("PHOTO3_DUPLICATE");
    }

    hashes.add(sha256);

    return {
      pose: photo.pose,
      mimeType: detectedMime,
      sizeBytes: photo.bytes.length,
      sha256
    };
  });

  return {
    evidence,
    consent: true,
    verificationStatus: "MANUAL_REVIEW_REQUIRED",
    livenessVerified: false,
    jokerC2AccessStatus: "denied"
  } as const;
}
