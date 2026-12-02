import {
  PHOTO3_MAX_REQUEST_BYTES
} from "./photo3-multipart";

export async function readPhoto3Form(
  request: Request
): Promise<FormData> {
  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^multipart\/form-data\s*;/i.test(contentType)
  ) {
    throw new Error("PHOTO3_CONTENT_TYPE_INVALID");
  }

  const declaredLength =
    request.headers.get("content-length");

  if (declaredLength !== null) {
    if (
      !/^\d+$/.test(declaredLength) ||
      !Number.isSafeInteger(Number(declaredLength)) ||
      Number(declaredLength) > PHOTO3_MAX_REQUEST_BYTES
    ) {
      throw new Error("PHOTO3_REQUEST_TOO_LARGE");
    }
  }

  if (!request.body) {
    throw new Error("PHOTO3_BODY_REQUIRED");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];

  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      total += value.byteLength;

      if (total > PHOTO3_MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);

        throw new Error("PHOTO3_REQUEST_TOO_LARGE");
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (total === 0) {
    throw new Error("PHOTO3_BODY_REQUIRED");
  }

  if (
    declaredLength !== null &&
    Number(declaredLength) !== total
  ) {
    throw new Error("PHOTO3_LENGTH_MISMATCH");
  }

  const bytes = new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return await new Response(bytes, {
      headers: {
        "content-type": contentType
      }
    }).formData();
  } catch {
    throw new Error("PHOTO3_MULTIPART_INVALID");
  }
}
