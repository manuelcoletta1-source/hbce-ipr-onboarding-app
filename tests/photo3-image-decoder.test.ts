import { describe, expect, it } from "vitest";
import sharp from "sharp";

import {
  validatePhoto3Images
} from "../lib/server/photo3-image-decoder";

import type {
  Photo3Input
} from "../lib/server/photo3-validator";

async function makeImage(
  color: string,
  width = 640,
  height = 480,
  format: "jpeg" | "png" = "jpeg"
) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color
    }
  }).toFormat(format).toBuffer();
}

async function photos(): Promise<[
  Photo3Input,
  Photo3Input,
  Photo3Input
]> {
  return [
    {
      pose: "FRONT",
      mimeType: "image/jpeg",
      bytes: await makeImage("#ff0000")
    },
    {
      pose: "LEFT",
      mimeType: "image/jpeg",
      bytes: await makeImage("#00ff00")
    },
    {
      pose: "RIGHT",
      mimeType: "image/jpeg",
      bytes: await makeImage("#0000ff")
    }
  ];
}

describe("PHOTO-3 full image decoding", () => {
  it("decodes three valid JPEG images", async () => {
    const result = await validatePhoto3Images(
      await photos(),
      true
    );

    expect(result.decoded).toHaveLength(3);
    expect(result.imageValidationStatus).toBe("DECODED");

    for (const item of result.decoded) {
      expect(item.imageDecoded).toBe(true);
      expect(item.width).toBe(640);
      expect(item.height).toBe(480);
    }
  });

  it("accepts a valid PNG image", async () => {
    const input = await photos();

    input[0].mimeType = "image/png";
    input[0].bytes = await makeImage(
      "#ff0000", 640, 480, "png"
    );

    const result = await validatePhoto3Images(
      input, true
    );

    expect(result.decoded[0]?.format).toBe("png");
  });

  it("rejects forged JPEG signatures", async () => {
    const input = await photos();

    input[0].bytes = new Uint8Array([
      255, 216, 255, 224, 1, 255, 217
    ]);

    await expect(
      validatePhoto3Images(input, true)
    ).rejects.toThrow();
  });

  it("rejects undersized images", async () => {
    const input = await photos();

    input[0].bytes = await makeImage(
      "#ff0000", 100, 100
    );

    await expect(
      validatePhoto3Images(input, true)
    ).rejects.toThrow("PHOTO3_DIMENSIONS_INVALID");
  });

  it("rejects excessive dimensions", async () => {
    const input = await photos();

    input[0].bytes = await makeImage(
      "#ff0000", 4097, 320
    );

    await expect(
      validatePhoto3Images(input, true)
    ).rejects.toThrow("PHOTO3_DIMENSIONS_INVALID");
  });

  it("rejects excessive pixel count", async () => {
    const input = await photos();

    input[0].bytes = await makeImage(
      "#ff0000", 3000, 3000
    );

    await expect(
      validatePhoto3Images(input, true)
    ).rejects.toThrow();
  });

  it("does not grant biometric authority", async () => {
    const result = await validatePhoto3Images(
      await photos(),
      true
    );

    expect(result.livenessVerified).toBe(false);

    expect(result.poseVerificationStatus).toBe(
      "MANUAL_REVIEW_REQUIRED"
    );

    expect(result.jokerC2AccessStatus).toBe("denied");
  });

  it("rejects missing consent", async () => {
    await expect(
      validatePhoto3Images(await photos(), false)
    ).rejects.toThrow("PHOTO3_CONSENT_REQUIRED");
  });
});
