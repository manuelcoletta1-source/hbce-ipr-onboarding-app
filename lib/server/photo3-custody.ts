import { randomUUID } from "node:crypto";

import type {
  PrivateArtifactMetadata,
  UploadPrivateArtifactInput
} from "./private-blob-artifact-store";

import {
  parsePhoto3Form
} from "./photo3-multipart";

import type {
  Photo3Pose
} from "./photo3-validator";

export type Photo3CustodyAuthority = {
  readonly subjectId: string;
  readonly onboardingId: string;
};

export type Photo3CustodyStorage = {
  uploadAndRegister(
    input: UploadPrivateArtifactInput
  ): Promise<PrivateArtifactMetadata>;
};

export type Photo3StoredEvidence = {
  readonly pose: Photo3Pose;
  readonly artifact: PrivateArtifactMetadata;
};

export class Photo3CustodyError extends Error {
  constructor(
    readonly acquisitionId: string,
    readonly registeredArtifacts:
      readonly Photo3StoredEvidence[],
    readonly primaryCause: unknown
  ) {
    super("PHOTO3_CUSTODY_INCOMPLETE");
    this.name = "Photo3CustodyError";
  }
}

export async function acquirePhoto3Evidence(
  authority: Photo3CustodyAuthority,
  form: FormData,
  storage: Photo3CustodyStorage
) {
  if (
    !authority.subjectId.trim() ||
    !authority.onboardingId.trim()
  ) {
    throw new Error(
      "PHOTO3_AUTHORITY_BINDING_REQUIRED"
    );
  }

  const parsed = await parsePhoto3Form(form);

  const acquisitionId = randomUUID();

  const registered: Photo3StoredEvidence[] = [];

  try {
    for (const photo of parsed.photos) {
      const expected =
        parsed.validation.evidence.find(
          (item) => item.pose === photo.pose
        );

      if (!expected) {
        throw new Error(
          "PHOTO3_EXPECTED_DIGEST_MISSING"
        );
      }

      const artifact =
        await storage.uploadAndRegister({
          subjectId: authority.subjectId,
          onboardingId: authority.onboardingId,
          artifactKind: "PHOTO_EVIDENCE",
          mimeType: photo.mimeType,
          body: photo.bytes
        });

      registered.push({
        pose: photo.pose,
        artifact
      });

      if (
        artifact.subjectId !== authority.subjectId ||
        artifact.onboardingId !== authority.onboardingId ||
        artifact.artifactKind !== "PHOTO_EVIDENCE" ||
        artifact.sha256 !== expected.sha256 ||
        artifact.mimeType !== expected.mimeType ||
        artifact.sizeBytes !== expected.sizeBytes ||
        !artifact.artifactId ||
        !artifact.blobReference
      ) {
        throw new Error(
          "PHOTO3_STORED_EVIDENCE_MISMATCH"
        );
      }
    }

    if (
      registered.length !== 3 ||
      new Set(
        registered.map(
          (item) => item.artifact.artifactId
        )
      ).size !== 3 ||
      new Set(
        registered.map(
          (item) => item.artifact.blobReference
        )
      ).size !== 3
    ) {
      throw new Error(
        "PHOTO3_CUSTODY_COUNT_INVALID"
      );
    }
  } catch (error) {
    throw new Photo3CustodyError(
      acquisitionId,
      [...registered],
      error
    );
  }

  return {
    acquisitionId,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    artifacts: registered,
    custodyStatus:
      "ARTIFACTS_REGISTERED_BATCH_PENDING",
    consent: true,
    verificationStatus:
      "MANUAL_REVIEW_REQUIRED",
    livenessVerified: false,
    jokerC2AccessStatus: "denied"
  } as const;
}
