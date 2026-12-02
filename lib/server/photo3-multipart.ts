import {
  PHOTO3_MAX_BYTES,
  type Photo3Input
} from "./photo3-validator";

import {
  validatePhoto3Images
} from "./photo3-image-decoder";

export const PHOTO3_MAX_REQUEST_BYTES =
  3 * PHOTO3_MAX_BYTES + 65536;

const allowedFields = new Set([
  "front",
  "left",
  "right",
  "consent"
]);

export async function parsePhoto3Form(
  form: FormData
) {
  for (const key of form.keys()) {
    if (!allowedFields.has(key)) {
      throw new Error("PHOTO3_UNKNOWN_FIELD");
    }
  }

  for (const key of allowedFields) {
    if (form.getAll(key).length !== 1) {
      throw new Error("PHOTO3_FIELD_COUNT_INVALID");
    }
  }

  if (form.get("consent") !== "true") {
    throw new Error("PHOTO3_CONSENT_REQUIRED");
  }

  const fields = [
    ["front", "FRONT"],
    ["left", "LEFT"],
    ["right", "RIGHT"]
  ] as const;

  const photos: Photo3Input[] = [];

  for (const [field, pose] of fields) {
    const file = form.get(field);

    if (!(file instanceof File)) {
      throw new Error("PHOTO3_FILE_REQUIRED");
    }

    if (
      file.size === 0 ||
      file.size > PHOTO3_MAX_BYTES
    ) {
      throw new Error("PHOTO3_SIZE_INVALID");
    }

    photos.push({
      pose,
      mimeType: file.type,
      bytes: new Uint8Array(
        await file.arrayBuffer()
      )
    });
  }

  const validation = await validatePhoto3Images(
    photos,
    true
  );

  return {
    photos,
    validation
  };
}
