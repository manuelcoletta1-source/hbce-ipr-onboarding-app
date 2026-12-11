import { createHash } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import {
  acquirePersistentPhoto3,
  type Photo3PersistentDependencies
} from "../lib/server/photo3-persistent-custody";

import type {
  UploadPrivateArtifactInput,
  PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

const authority = {
  subjectId: "LAB-SUBJECT",
  onboardingId: "LAB-ONBOARDING"
};

async function validForm() {
  const form = new FormData();

  const fields = [
    ["front", "#ff0000"],
    ["left", "#00ff00"],
    ["right", "#0000ff"]
  ] as const;

  for (const [field, background] of fields) {
    const bytes = await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 3,
        background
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

function fixture() {
  const events: string[] = [];

  const begin = vi.fn<
    Photo3PersistentDependencies["acquisitions"]["begin"]
  >(async () => {
    events.push("BEGIN");
  });

  const registerBatch = vi.fn<
    Photo3PersistentDependencies["intents"]["registerBatch"]
  >(async () => {
    events.push("INTENTS");
  });

  const upload = vi.fn(
    async (
      input: UploadPrivateArtifactInput
    ): Promise<PrivateArtifactMetadata> => {
      events.push("UPLOAD");

      if (!input.reservation) {
        throw new Error("RESERVATION_MISSING");
      }

      if (!(input.body instanceof Uint8Array)) {
        throw new Error("INVALID_TEST_BODY");
      }

      return {
        artifactId: input.reservation.artifactId,
        blobReference:
          input.reservation.blobReference,
        subjectId: input.subjectId,
        onboardingId: input.onboardingId,
        artifactKind: input.artifactKind,
        sha256: createHash("sha256")
          .update(input.body)
          .digest("hex"),
        mimeType: input.mimeType,
        sizeBytes: input.body.byteLength,
        createdAt: new Date().toISOString()
      };
    }
  );

  const insert = vi.fn<
    Photo3PersistentDependencies["metadata"]["insert"]
  >(async artifact => {
    events.push("REGISTER");
    return artifact;
  });

  const linkArtifact = vi.fn<
    Photo3PersistentDependencies["acquisitions"]["linkArtifact"]
  >(async () => {
    events.push("LINK");
  });

  const finish = vi.fn<
    Photo3PersistentDependencies["acquisitions"]["finish"]
  >(async (_binding, status) => {
    events.push(status);
  });

  const dependencies: Photo3PersistentDependencies = {
    acquisitions: {
      begin,
      linkArtifact,
      finish
    },
    intents: {
      registerBatch
    },
    blob: {
      upload
    },
    metadata: {
      insert
    }
  };

  return {
    dependencies,
    events,
    begin,
    registerBatch,
    upload,
    insert,
    linkArtifact,
    finish
  };
}

describe("PHOTO3 persistent custody", () => {
  it("completes custody in strict execution order", async () => {
    const f = fixture();

    const result = await acquirePersistentPhoto3(
      authority,
      await validForm(),
      f.dependencies
    );

    expect(f.events).toEqual([
      "BEGIN",
      "INTENTS",
      "UPLOAD", "REGISTER", "LINK",
      "UPLOAD", "REGISTER", "LINK",
      "UPLOAD", "REGISTER", "LINK",
      "COMPLETE"
    ]);

    expect(result).toMatchObject({
      custodyStatus: "COMPLETE",
      evidencePersisted: true,
      verificationStatus:
        "MANUAL_REVIEW_REQUIRED",
      livenessVerified: false,
      jokerC2AccessStatus: "denied"
    });

    expect(f.upload).toHaveBeenCalledTimes(3);
    expect(f.insert).toHaveBeenCalledTimes(3);
    expect(f.linkArtifact).toHaveBeenCalledTimes(3);
  });

  it("binds uploads to registered intents", async () => {
    const f = fixture();

    await acquirePersistentPhoto3(
      authority,
      await validForm(),
      f.dependencies
    );

    const [binding, intents] =
      f.registerBatch.mock.calls[0]!;

    expect(binding).toMatchObject(authority);
    expect(intents).toHaveLength(3);

    for (const [input] of f.upload.mock.calls) {
      expect(intents).toContainEqual(
        expect.objectContaining({
          artifactId:
            input.reservation?.artifactId,
          blobReference:
            input.reservation?.blobReference
        })
      );

      expect(input.subjectId)
        .toBe(authority.subjectId);

      expect(input.onboardingId)
        .toBe(authority.onboardingId);
    }
  });

  it("rejects missing authority before persistence", async () => {
    const f = fixture();

    await expect(
      acquirePersistentPhoto3(
        { ...authority, subjectId: "" },
        await validForm(),
        f.dependencies
      )
    ).rejects.toThrow(
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );

    expect(f.events).toEqual([]);
  });

  it("rejects invalid evidence before persistence", async () => {
    const f = fixture();
    const form = await validForm();

    form.delete("right");

    await expect(
      acquirePersistentPhoto3(
        authority,
        form,
        f.dependencies
      )
    ).rejects.toThrow();

    expect(f.events).toEqual([]);
  });

  it("does not upload after uncertain acquisition creation", async () => {
    const f = fixture();

    f.begin.mockRejectedValueOnce(
      new Error("DATABASE_CONNECTION_LOST")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "BEGIN_ACQUISITION",
      reconciliationRecorded: false
    });

    expect(f.registerBatch).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.finish).not.toHaveBeenCalled();
  });

  it("does not upload before intent confirmation", async () => {
    const f = fixture();

    f.registerBatch.mockRejectedValueOnce(
      new Error("INTENT_WRITE_UNCONFIRMED")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "REGISTER_INTENTS",
      reconciliationRecorded: true
    });

    expect(f.upload).not.toHaveBeenCalled();

    expect(f.finish).toHaveBeenCalledWith(
      expect.objectContaining(authority),
      "RECONCILIATION_REQUIRED"
    );
  });

  it("records reconciliation after upload failure", async () => {
    const f = fixture();

    f.upload.mockRejectedValueOnce(
      new Error("BLOB_UPLOAD_FAILED")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "UPLOAD_FRONT",
      reconciliationRecorded: true
    });

    expect(f.insert).not.toHaveBeenCalled();
    expect(f.linkArtifact).not.toHaveBeenCalled();
  });

  it("rejects metadata inconsistent with intent", async () => {
    const f = fixture();

    const original = f.upload.getMockImplementation()!;

    f.upload.mockImplementationOnce(
      async input => ({
        ...await original(input),
        sha256: "f".repeat(64)
      })
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "UPLOAD_FRONT",
      reconciliationRecorded: true
    });

    expect(f.insert).not.toHaveBeenCalled();
  });

  it("records reconciliation after metadata failure", async () => {
    const f = fixture();

    f.insert.mockRejectedValueOnce(
      new Error("METADATA_WRITE_UNCERTAIN")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "REGISTER_FRONT",
      reconciliationRecorded: true
    });

    expect(f.upload).toHaveBeenCalledTimes(1);
    expect(f.linkArtifact).not.toHaveBeenCalled();
  });

  it("records reconciliation after link failure", async () => {
    const f = fixture();

    f.linkArtifact.mockRejectedValueOnce(
      new Error("LINK_WRITE_FAILED")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "LINK_FRONT",
      reconciliationRecorded: true
    });

    expect(f.upload).toHaveBeenCalledTimes(1);
  });

  it("does not claim completion after uncertain final write", async () => {
    const f = fixture();

    f.finish.mockRejectedValueOnce(
      new Error("COMPLETION_UNCERTAIN")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "COMPLETE_ACQUISITION",
      reconciliationRecorded: true
    });

    expect(f.finish).toHaveBeenCalledTimes(2);
  });

  it("preserves uncertainty if reconciliation cannot be recorded", async () => {
    const f = fixture();

    f.upload.mockRejectedValueOnce(
      new Error("BLOB_UPLOAD_FAILED")
    );

    f.finish.mockRejectedValueOnce(
      new Error("DATABASE_UNAVAILABLE")
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "UPLOAD_FRONT",
      reconciliationRecorded: false
    });
  });
});

describe("PHOTO3 registered metadata integrity", () => {
  it("rejects inconsistent registered metadata", async () => {
    const f = fixture();

    f.insert.mockImplementationOnce(
      async artifact => ({
        ...artifact,
        subjectId: "OTHER-SUBJECT"
      })
    );

    await expect(
      acquirePersistentPhoto3(
        authority,
        await validForm(),
        f.dependencies
      )
    ).rejects.toMatchObject({
      stage: "REGISTER_FRONT",
      reconciliationRecorded: true
    });

    expect(f.upload).toHaveBeenCalledTimes(1);

    expect(f.linkArtifact)
      .not.toHaveBeenCalled();

    expect(f.finish).toHaveBeenCalledWith(
      expect.objectContaining(authority),
      "RECONCILIATION_REQUIRED"
    );
  });
});

describe("PHOTO3 encrypted persistence", () => {
  it("uploads only authenticated encrypted envelopes", async () => {
    const f = fixture();
    const form = await validForm();
    const root = Buffer.alloc(32, 7);

    await acquirePersistentPhoto3(
      authority,
      form,
      f.dependencies,
      { keyId: "TEST-CUSTODY-02", root }
    );

    const [binding, intents] =
      f.registerBatch.mock.calls[0]!;

    expect(binding.protocolVersion)
      .toBe("HBCE-PHOTO3-v2.0");

    expect(intents).toHaveLength(3);

    for (const [upload] of f.upload.mock.calls) {
      expect(upload.mimeType)
        .toBe("application/octet-stream");

      expect(Buffer.from(
        upload.body as Uint8Array
      ).subarray(0, 10).toString())
        .toBe("HBCEPHOTO2");
    }

    expect(f.upload).toHaveBeenCalledTimes(3);
    expect(f.finish).toHaveBeenCalledWith(
      expect.objectContaining({
        protocolVersion: "HBCE-PHOTO3-v2.0"
      }),
      "COMPLETE"
    );
  });
});
