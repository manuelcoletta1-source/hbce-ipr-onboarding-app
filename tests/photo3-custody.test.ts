import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

import {
  acquirePhoto3Evidence
} from "../lib/server/photo3-custody";

import type {
  UploadPrivateArtifactInput,
  PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

const authority = {
  subjectId: "SUBJECT-TEST-001",
  onboardingId: "ONBOARDING-TEST-001"
};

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

async function register(
  input: UploadPrivateArtifactInput
): Promise<PrivateArtifactMetadata> {
  const bytes =
    input.body instanceof Blob
      ? new Uint8Array(
          await input.body.arrayBuffer()
        )
      : new Uint8Array(input.body);

  return {
    artifactId: randomUUID(),
    subjectId: input.subjectId,
    onboardingId: input.onboardingId,
    artifactKind: input.artifactKind,
    blobReference:
      `hbce-private/test/${randomUUID()}`,
    sha256: createHash("sha256")
      .update(bytes)
      .digest("hex"),
    mimeType: input.mimeType,
    sizeBytes: bytes.byteLength,
    createdAt: new Date().toISOString()
  };
}

describe("PHOTO3 private custody coordinator", () => {
  it("registers three bound artifacts", async () => {
    const storage = {
      uploadAndRegister: vi.fn(register)
    };

    const result = await acquirePhoto3Evidence(
      authority,
      await validForm(),
      storage
    );

    expect(result.artifacts).toHaveLength(3);

    expect(
      storage.uploadAndRegister
    ).toHaveBeenCalledTimes(3);

    expect(
      result.artifacts.map((item) => item.pose)
    ).toEqual(["FRONT", "LEFT", "RIGHT"]);

    for (const item of result.artifacts) {
      expect(item.artifact.subjectId)
        .toBe(authority.subjectId);

      expect(item.artifact.onboardingId)
        .toBe(authority.onboardingId);
    }
  });

  it("rejects absent authority before storage", async () => {
    const storage = {
      uploadAndRegister: vi.fn(register)
    };

    await expect(
      acquirePhoto3Evidence(
        { ...authority, subjectId: "" },
        await validForm(),
        storage
      )
    ).rejects.toThrow(
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );

    expect(
      storage.uploadAndRegister
    ).not.toHaveBeenCalled();
  });

  it("rejects invalid evidence before storage", async () => {
    const storage = {
      uploadAndRegister: vi.fn(register)
    };

    const form = await validForm();

    form.delete("right");

    await expect(
      acquirePhoto3Evidence(
        authority,
        form,
        storage
      )
    ).rejects.toThrow();

    expect(
      storage.uploadAndRegister
    ).not.toHaveBeenCalled();
  });

  it("rejects a partial acquisition", async () => {
    const storage = {
      uploadAndRegister: vi.fn(register)
    };

    storage.uploadAndRegister
      .mockImplementationOnce(register)
      .mockRejectedValueOnce(
        new Error("STORAGE_UNAVAILABLE")
      );

    await expect(
      acquirePhoto3Evidence(
        authority,
        await validForm(),
        storage
      )
    ).rejects.toMatchObject({
      message: "PHOTO3_CUSTODY_INCOMPLETE",
      registeredArtifacts: [
        expect.objectContaining({
          pose: "FRONT"
        })
      ]
    });

    expect(
      storage.uploadAndRegister
    ).toHaveBeenCalledTimes(2);
  });

  it("rejects mismatched subject binding", async () => {
    const storage = {
      uploadAndRegister: vi.fn(
        async (input: UploadPrivateArtifactInput) => ({
          ...await register(input),
          subjectId: "OTHER-SUBJECT"
        })
      )
    };

    await expect(
      acquirePhoto3Evidence(
        authority,
        await validForm(),
        storage
      )
    ).rejects.toThrow(
      "PHOTO3_CUSTODY_INCOMPLETE"
    );
  });

  it("rejects mismatched stored digest", async () => {
    const storage = {
      uploadAndRegister: vi.fn(
        async (input: UploadPrivateArtifactInput) => ({
          ...await register(input),
          sha256: "0".repeat(64)
        })
      )
    };

    await expect(
      acquirePhoto3Evidence(
        authority,
        await validForm(),
        storage
      )
    ).rejects.toThrow(
      "PHOTO3_CUSTODY_INCOMPLETE"
    );
  });

  it("does not grant operational authority", async () => {
    const result = await acquirePhoto3Evidence(
      authority,
      await validForm(),
      { uploadAndRegister: register }
    );

    expect(result.custodyStatus).toBe(
      "ARTIFACTS_REGISTERED_BATCH_PENDING"
    );

    expect(result.verificationStatus).toBe(
      "MANUAL_REVIEW_REQUIRED"
    );

    expect(result.livenessVerified).toBe(false);

    expect(result.jokerC2AccessStatus)
      .toBe("denied");
  });
});
