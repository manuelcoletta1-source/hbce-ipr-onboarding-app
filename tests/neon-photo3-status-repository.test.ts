import { describe, expect, it, vi } from "vitest";

import {
  NeonPhoto3StatusRepository
} from "../lib/server/neon-photo3-status-repository";

import type {
  PrivateArtifactQueryExecutor
} from "../lib/server/neon-private-artifact-repository";

const authority = {
  subjectId: "LAB-SUBJECT",
  onboardingId: "LAB-ONBOARDING"
};

function fixture(
  overrides: Record<string, unknown> = {}
) {
  const row = {
    acquisition_id: "LAB-ACQUISITION",
    subject_id: authority.subjectId,
    onboarding_id: authority.onboardingId,
    status: "COMPLETE",
    verification_status:
      "MANUAL_REVIEW_REQUIRED",
    liveness_verified: false,
    intent_count: "3",
    linked_count: "3",
    ...overrides
  };

  const executor =
    vi.fn<PrivateArtifactQueryExecutor>();

  executor.mockResolvedValue([row]);

  const repository =
    new NeonPhoto3StatusRepository(executor);

  return { repository, executor, row };
}

describe("PHOTO3 persistent status", () => {
  it("returns complete custody without biometric authority", async () => {
    const { repository, executor } = fixture();

    await expect(
      repository.getActive(authority)
    ).resolves.toEqual({
      acquisitionId: "LAB-ACQUISITION",
      status: "COMPLETE",
      intentCount: 3,
      linkedCount: 3,
      verificationStatus:
        "MANUAL_REVIEW_REQUIRED",
      livenessVerified: false,
      jokerC2AccessStatus: "denied"
    });

    expect(executor).toHaveBeenCalledWith(
      expect.any(String),
      [
        authority.subjectId,
        authority.onboardingId
      ]
    );
  });

  it("returns null when no active acquisition exists", async () => {
    const { repository, executor } = fixture();

    executor.mockResolvedValueOnce([]);

    await expect(
      repository.getActive(authority)
    ).resolves.toBeNull();
  });

  it("returns incomplete staging custody", async () => {
    const { repository } = fixture({
      status: "STAGING",
      intent_count: "3",
      linked_count: "1"
    });

    await expect(
      repository.getActive(authority)
    ).resolves.toMatchObject({
      status: "STAGING",
      intentCount: 3,
      linkedCount: 1
    });
  });

  it("returns reconciliation state", async () => {
    const { repository } = fixture({
      status: "RECONCILIATION_REQUIRED",
      linked_count: "2"
    });

    await expect(
      repository.getActive(authority)
    ).resolves.toMatchObject({
      status: "RECONCILIATION_REQUIRED",
      livenessVerified: false
    });
  });

  it("rejects cross-subject data", async () => {
    const { repository } = fixture({
      subject_id: "OTHER-SUBJECT"
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_STATUS_BINDING_INVALID"
    );
  });

  it("rejects cross-onboarding data", async () => {
    const { repository } = fixture({
      onboarding_id: "OTHER-ONBOARDING"
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_STATUS_BINDING_INVALID"
    );
  });

  it("rejects fabricated liveness", async () => {
    const { repository } = fixture({
      liveness_verified: true
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_STATUS_BINDING_INVALID"
    );
  });

  it("rejects incomplete completed custody", async () => {
    const { repository } = fixture({
      linked_count: "2"
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_COMPLETE_EVIDENCE_INCONSISTENT"
    );
  });

  it("rejects invalid counts", async () => {
    const { repository } = fixture({
      intent_count: "4"
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_STATUS_COUNT_INVALID"
    );
  });

  it("rejects more links than intents", async () => {
    const { repository } = fixture({
      status: "STAGING",
      intent_count: "1",
      linked_count: "2"
    });

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_STATUS_COUNT_INVALID"
    );
  });

  it("rejects multiple active acquisitions", async () => {
    const { repository, executor, row } =
      fixture();

    executor.mockResolvedValueOnce([
      row,
      {
        ...row,
        acquisition_id: "OTHER-ACQUISITION"
      }
    ]);

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "PHOTO3_ACTIVE_BATCH_CONFLICT"
    );
  });

  it("rejects missing authority before SQL", async () => {
    const { repository, executor } = fixture();

    await expect(
      repository.getActive({
        ...authority,
        subjectId: ""
      })
    ).rejects.toThrow(
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );

    expect(executor).not.toHaveBeenCalled();
  });

  it("propagates database unavailability", async () => {
    const { repository, executor } = fixture();

    executor.mockRejectedValueOnce(
      new Error("DATABASE_UNAVAILABLE")
    );

    await expect(
      repository.getActive(authority)
    ).rejects.toThrow(
      "DATABASE_UNAVAILABLE"
    );
  });
});
