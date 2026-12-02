import { describe, expect, it, vi } from "vitest";

import {
  NeonPhoto3UploadIntentRepository,
  type Photo3UploadIntent
} from "../lib/server/neon-photo3-upload-intent-repository";

import type {
  PrivateArtifactQueryExecutor
} from "../lib/server/neon-private-artifact-repository";

const binding = {
  acquisitionId: "LAB-ACQUISITION",
  onboardingId: "LAB-ONBOARDING",
  subjectId: "LAB-SUBJECT"
};

function fixture() {
  const poses = ["FRONT", "LEFT", "RIGHT"] as const;

  const intents: Photo3UploadIntent[] =
    poses.map((pose, index) => ({
      pose,
      artifactId:
        `artifact_00000000-0000-4000-8000-00000000000${index + 1}`,
      blobReference:
        `hbce-private/photo-evidence/00000000-0000-4000-8000-00000000000${index + 4}`,
      sha256: String(index + 1).repeat(64),
      mimeType: "image/jpeg",
      sizeBytes: 2048
    }));

  const rows = intents.map(intent => ({
    acquisition_id: binding.acquisitionId,
    onboarding_id: binding.onboardingId,
    subject_id: binding.subjectId,
    pose: intent.pose,
    artifact_id: intent.artifactId,
    blob_reference: intent.blobReference,
    sha256: intent.sha256,
    mime_type: intent.mimeType,
    size_bytes: String(intent.sizeBytes)
  }));

  const executor =
    vi.fn<PrivateArtifactQueryExecutor>();

  executor.mockResolvedValue(rows);

  const repository =
    new NeonPhoto3UploadIntentRepository(executor);

  return {
    repository,
    executor,
    intents,
    rows
  };
}

describe("PHOTO3 persistent upload intents", () => {
  it("registers three intents in one SQL statement", async () => {
    const { repository, executor, intents } =
      fixture();

    await repository.registerBatch(binding, intents);

    expect(executor).toHaveBeenCalledTimes(1);

    const [query, parameters] =
      executor.mock.calls[0]!;

    expect(query).toContain(
      "INSERT INTO hbce_photo3_upload_intents"
    );

    expect(query).toContain(
      "jsonb_to_recordset"
    );

    expect(parameters.slice(0, 3)).toEqual([
      binding.acquisitionId,
      binding.onboardingId,
      binding.subjectId
    ]);

    expect(
      JSON.parse(String(parameters[3]))
    ).toHaveLength(3);
  });

  it("rejects incomplete intent batches", async () => {
    const { repository, executor, intents } =
      fixture();

    await expect(
      repository.registerBatch(
        binding,
        intents.slice(0, 2)
      )
    ).rejects.toThrow(
      "PHOTO3_INTENT_BATCH_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects duplicate poses", async () => {
    const { repository, executor, intents } =
      fixture();

    const invalid = intents.map(intent => ({
      ...intent,
      pose: "FRONT" as const
    }));

    await expect(
      repository.registerBatch(binding, invalid)
    ).rejects.toThrow(
      "PHOTO3_INTENT_BATCH_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects duplicate digests", async () => {
    const { repository, executor, intents } =
      fixture();

    const invalid = intents.map(intent => ({
      ...intent,
      sha256: "a".repeat(64)
    }));

    await expect(
      repository.registerBatch(binding, invalid)
    ).rejects.toThrow(
      "PHOTO3_INTENT_BATCH_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects invalid digest format", async () => {
    const { repository, executor, intents } =
      fixture();

    const invalid = intents.map((intent, index) =>
      index === 0
        ? { ...intent, sha256: "invalid" }
        : intent
    );

    await expect(
      repository.registerBatch(binding, invalid)
    ).rejects.toThrow(
      "PHOTO3_INTENT_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects oversized artifacts", async () => {
    const { repository, executor, intents } =
      fixture();

    const invalid = intents.map(intent => ({
      ...intent,
      sizeBytes: 1048577
    }));

    await expect(
      repository.registerBatch(binding, invalid)
    ).rejects.toThrow(
      "PHOTO3_INTENT_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects missing subject binding", async () => {
    const { repository, executor, intents } =
      fixture();

    await expect(
      repository.registerBatch(
        { ...binding, subjectId: "" },
        intents
      )
    ).rejects.toThrow(
      "PHOTO3_BINDING_INVALID"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects incomplete database confirmation", async () => {
    const {
      repository, executor, intents, rows
    } = fixture();

    executor.mockResolvedValueOnce(
      rows.slice(0, 2)
    );

    await expect(
      repository.registerBatch(binding, intents)
    ).rejects.toThrow(
      "PHOTO3_INTENT_REGISTRATION_UNCONFIRMED"
    );
  });

  it("rejects mismatched database binding", async () => {
    const {
      repository, executor, intents, rows
    } = fixture();

    executor.mockResolvedValueOnce(
      rows.map(row => ({
        ...row,
        subject_id: "OTHER-SUBJECT"
      }))
    );

    await expect(
      repository.registerBatch(binding, intents)
    ).rejects.toThrow(
      "PHOTO3_INTENT_REGISTRATION_UNCONFIRMED"
    );
  });

  it("propagates uncertain database outcomes", async () => {
    const { repository, executor, intents } =
      fixture();

    executor.mockRejectedValueOnce(
      new Error("DATABASE_CONNECTION_LOST")
    );

    await expect(
      repository.registerBatch(binding, intents)
    ).rejects.toThrow(
      "DATABASE_CONNECTION_LOST"
    );
  });
});
