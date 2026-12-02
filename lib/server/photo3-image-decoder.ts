import sharp from "sharp";

import {
  validatePhoto3,
  type Photo3Input
} from "./photo3-validator";

export const PHOTO3_MIN_DIMENSION = 320;
export const PHOTO3_MAX_DIMENSION = 4096;
export const PHOTO3_MAX_PIXELS = 8_000_000;

export async function validatePhoto3Images(
  photos: readonly Photo3Input[],
  consent: boolean
) {
  const snapshot = photos.map((photo) => ({
    ...photo,
    bytes: Uint8Array.from(photo.bytes)
  }));

  const preliminary = validatePhoto3(
    snapshot,
    consent
  );

  const decoded = [];

  for (const photo of snapshot) {
    const image = sharp(
      Buffer.from(photo.bytes),
      {
        failOn: "warning",
        limitInputPixels: PHOTO3_MAX_PIXELS,
        sequentialRead: true
      }
    );

    const metadata = await image.metadata();

    const expectedFormat =
      photo.mimeType === "image/jpeg"
        ? "jpeg"
        : "png";

    if (metadata.format !== expectedFormat) {
      throw new Error("PHOTO3_DECODE_FORMAT_INVALID");
    }

    if ((metadata.pages ?? 1) !== 1) {
      throw new Error("PHOTO3_MULTIPAGE_REJECTED");
    }

    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;

    if (
      width < PHOTO3_MIN_DIMENSION ||
      height < PHOTO3_MIN_DIMENSION ||
      width > PHOTO3_MAX_DIMENSION ||
      height > PHOTO3_MAX_DIMENSION ||
      width * height > PHOTO3_MAX_PIXELS
    ) {
      throw new Error("PHOTO3_DIMENSIONS_INVALID");
    }

    const { info } = await image
      .rotate()
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });

    decoded.push({
      pose: photo.pose,
      format: expectedFormat,
      width: info.width,
      height: info.height,
      imageDecoded: true,
      exifPresent: Boolean(metadata.exif)
    });
  }

  return {
    ...preliminary,
    decoded,
    imageValidationStatus: "DECODED",
    poseVerificationStatus: "MANUAL_REVIEW_REQUIRED",
    livenessVerified: false,
    jokerC2AccessStatus: "denied"
  } as const;
}
