import { describe, expect, it } from "vitest";
import sharp from "sharp";

import {
  parsePhoto3Form
} from "../lib/server/photo3-multipart";

async function validForm() {
  const form = new FormData();

  const fields = [
    ["front", "#ff0000"],
    ["left", "#00ff00"],
    ["right", "#0000ff"]
  ] as const;

  for (const [field, color] of fields) {
    const bytes = await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 3,
        background: color
      }
    }).jpeg().toBuffer();

    form.set(
      field,
      new File(
        [Uint8Array.from(bytes)],
        `${field}.jpg`,
        { type: "image/jpeg" }
      )
    );
  }

  form.set("consent", "true");

  return form;
}

describe("PHOTO-3 multipart boundary", () => {
  it("accepts three valid images", async () => {
    const result = await parsePhoto3Form(
      await validForm()
    );

    expect(result.photos).toHaveLength(3);
    expect(result.validation.decoded).toHaveLength(3);
    expect(
      result.validation.livenessVerified
    ).toBe(false);
  });

  it("rejects missing images", async () => {
    const form = await validForm();
    form.delete("left");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_FIELD_COUNT_INVALID");
  });

  it("rejects duplicate multipart fields", async () => {
    const form = await validForm();
    form.append("consent", "true");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_FIELD_COUNT_INVALID");
  });

  it("rejects client supplied subject identifiers", async () => {
    const form = await validForm();
    form.set("subjectId", "untrusted-subject");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_UNKNOWN_FIELD");
  });

  it("rejects client supplied verification states", async () => {
    const form = await validForm();
    form.set("liveness_verified", "true");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_UNKNOWN_FIELD");
  });

  it("rejects client supplied hashes", async () => {
    const form = await validForm();
    form.set("sha256", "untrusted-hash");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_UNKNOWN_FIELD");
  });

  it("rejects absent consent", async () => {
    const form = await validForm();
    form.set("consent", "false");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_CONSENT_REQUIRED");
  });

  it("rejects text instead of an image", async () => {
    const form = await validForm();
    form.set("front", "not-an-image");

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_FILE_REQUIRED");
  });

  it("rejects malformed image content", async () => {
    const form = await validForm();

    form.set(
      "front",
      new File(
        [new Uint8Array([1, 2, 3])],
        "invalid.jpg",
        { type: "image/jpeg" }
      )
    );

    await expect(
      parsePhoto3Form(form)
    ).rejects.toThrow("PHOTO3_FORMAT_INVALID");
  });
});
