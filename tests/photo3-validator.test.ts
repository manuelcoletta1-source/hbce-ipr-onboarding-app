import { describe, expect, it } from "vitest";
import {
  validatePhoto3,
  PHOTO3_MAX_BYTES,
  type Photo3Input
} from "../lib/server/photo3-validator";

function sample(value: number): Uint8Array {
  return new Uint8Array([
    255, 216, 255, 224, value, 255, 217
  ]);
}

function photos(): [
  Photo3Input,
  Photo3Input,
  Photo3Input
] {
  return [
    {
      pose: "FRONT",
      mimeType: "image/jpeg",
      bytes: sample(1)
    },
    {
      pose: "LEFT",
      mimeType: "image/jpeg",
      bytes: sample(2)
    },
    {
      pose: "RIGHT",
      mimeType: "image/jpeg",
      bytes: sample(3)
    }
  ];
}

describe("PHOTO-3 preliminary evidence validator", () => {
  it("accepts three distinct signature fixtures", () => {
    const result = validatePhoto3(photos(), true);

    expect(result.evidence).toHaveLength(3);

    for (const item of result.evidence) {
      expect(item.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("never grants biometric authority", () => {
    const result = validatePhoto3(photos(), true);

    expect(result.livenessVerified).toBe(false);
    expect(result.verificationStatus).toBe(
      "MANUAL_REVIEW_REQUIRED"
    );
    expect(result.jokerC2AccessStatus).toBe("denied");
  });

  it("rejects missing consent", () => {
    expect(() => validatePhoto3(photos(), false))
      .toThrow("PHOTO3_CONSENT_REQUIRED");
  });

  it("rejects missing photographs", () => {
    expect(() => validatePhoto3(photos().slice(0, 2), true))
      .toThrow("PHOTO3_COUNT_INVALID");
  });

  it("rejects additional photographs", () => {
    const input = photos();

    input.push(input[0]);

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_COUNT_INVALID");
  });

  it("rejects repeated pose labels", () => {
    const input = photos();

    input[1].pose = "FRONT";

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_POSE_INVALID");
  });

  it("rejects identical bytes", () => {
    const input = photos();

    input[1].bytes = input[0].bytes;

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_DUPLICATE");
  });

  it("rejects unsupported content", () => {
    const input = photos();

    input[0].bytes = new Uint8Array([1, 2, 3]);

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_FORMAT_INVALID");
  });

  it("rejects MIME mismatch", () => {
    const input = photos();

    input[0].mimeType = "image/png";

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_FORMAT_INVALID");
  });

  it("rejects empty content", () => {
    const input = photos();

    input[0].bytes = new Uint8Array();

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_SIZE_INVALID");
  });

  it("rejects oversized content", () => {
    const input = photos();

    input[0].bytes = new Uint8Array(
      PHOTO3_MAX_BYTES + 1
    );

    expect(() => validatePhoto3(input, true))
      .toThrow("PHOTO3_SIZE_INVALID");
  });
});
