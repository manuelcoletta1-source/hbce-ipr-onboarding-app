import {
  describe,
  expect,
  it,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  NeonPhoto3AcquisitionRepository
} from "../lib/server/neon-photo3-acquisition-repository";

import type {
  PrivateArtifactQueryExecutor
} from "../lib/server/neon-private-artifact-repository";

const binding = {
  acquisitionId: "ACQUISITION-001",
  subjectId: "SUBJECT-001",
  onboardingId: "ONBOARDING-001"
};

describe("PHOTO3 acquisition repository", () => {
  it("creates a bound staging acquisition", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([{
          acquisition_id: binding.acquisitionId,
          status: "STAGING"
        }]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await repository.begin(binding, true);

    expect(executor).toHaveBeenCalledWith(
      expect.stringContaining(
        "INSERT INTO hbce_photo3_acquisitions"
      ),
      [
        binding.acquisitionId,
        binding.onboardingId,
        binding.subjectId
      ]
    );
  });

  it("rejects absent consent", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>();

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await expect(
      repository.begin(binding, false)
    ).rejects.toThrow("PHOTO3_CONSENT_REQUIRED");

    expect(executor).not.toHaveBeenCalled();
  });

  it("rejects missing subject binding", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>();

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await expect(
      repository.begin(
        { ...binding, subjectId: "" },
        true
      )
    ).rejects.toThrow("PHOTO3_BINDING_INVALID");

    expect(executor).not.toHaveBeenCalled();
  });

  it("registers an artifact with its pose", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([{
          acquisition_id: binding.acquisitionId,
          artifact_id: "ARTIFACT-001",
          pose: "FRONT"
        }]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await repository.linkArtifact({
      ...binding,
      artifactId: "ARTIFACT-001",
      pose: "FRONT"
    });

    expect(executor).toHaveBeenCalledWith(
      expect.stringContaining(
        "INSERT INTO hbce_photo3_acquisition_artifacts"
      ),
      [
        binding.acquisitionId,
        binding.onboardingId,
        binding.subjectId,
        "ARTIFACT-001",
        "FRONT"
      ]
    );
  });

  it("rejects an invalid database response", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await expect(
      repository.begin(binding, true)
    ).rejects.toThrow("PHOTO3_BEGIN_FAILED");
  });

  it("completes only a staging acquisition", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([{
          acquisition_id: binding.acquisitionId,
          status: "COMPLETE"
        }]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await repository.finish(binding, "COMPLETE");

    expect(executor).toHaveBeenCalledWith(
      expect.stringContaining(
        "AND status = 'STAGING'"
      ),
      [
        binding.acquisitionId,
        binding.onboardingId,
        binding.subjectId,
        "COMPLETE"
      ]
    );
  });

  it("propagates database completeness rejection", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockRejectedValue(
          new Error("PHOTO3_EVIDENCE_INCOMPLETE")
        );

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await expect(
      repository.finish(binding, "COMPLETE")
    ).rejects.toThrow("PHOTO3_EVIDENCE_INCOMPLETE");
  });

  it("supports reconciliation status", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([{
          acquisition_id: binding.acquisitionId,
          status: "RECONCILIATION_REQUIRED"
        }]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await repository.finish(
      binding,
      "RECONCILIATION_REQUIRED"
    );

    expect(executor).toHaveBeenCalledTimes(1);
  });

  it("rejects completion without an updated row", async () => {
    const executor =
      vi.fn<PrivateArtifactQueryExecutor>()
        .mockResolvedValue([]);

    const repository =
      new NeonPhoto3AcquisitionRepository(executor);

    await expect(
      repository.finish(binding, "COMPLETE")
    ).rejects.toThrow("PHOTO3_FINISH_FAILED");
  });
});
