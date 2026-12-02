import "server-only";

import { randomUUID } from "node:crypto";

import { parsePhoto3Form } from "./photo3-multipart";

import type {
  Photo3BatchBinding,
  Photo3ArtifactLink,
  Photo3TerminalStatus
} from "./neon-photo3-acquisition-repository";

import type {
  Photo3UploadIntent
} from "./neon-photo3-upload-intent-repository";

import type {
  PrivateArtifactMetadata,
  UploadPrivateArtifactInput
} from "./private-blob-artifact-store";

export type Photo3PersistentDependencies = {
  readonly acquisitions: {
    begin(
      binding: Photo3BatchBinding,
      consent: boolean
    ): Promise<void>;

    linkArtifact(
      input: Photo3ArtifactLink
    ): Promise<void>;

    finish(
      binding: Photo3BatchBinding,
      status: Photo3TerminalStatus
    ): Promise<void>;
  };

  readonly intents: {
    registerBatch(
      binding: Photo3BatchBinding,
      intents: readonly Photo3UploadIntent[]
    ): Promise<void>;
  };

  readonly blob: {
    upload(
      input: UploadPrivateArtifactInput
    ): Promise<PrivateArtifactMetadata>;
  };

  readonly metadata: {
    insert(
      artifact: PrivateArtifactMetadata
    ): Promise<PrivateArtifactMetadata>;
  };
};

export class Photo3PersistentCustodyError
  extends Error {
  constructor(
    readonly acquisitionId: string,
    readonly stage: string,
    readonly primaryCause: unknown,
    readonly reconciliationRecorded: boolean
  ) {
    super("PHOTO3_PERSISTENT_CUSTODY_UNCONFIRMED");
    this.name = "Photo3PersistentCustodyError";
  }
}

export async function acquirePersistentPhoto3(
  authority: {
    readonly subjectId: string;
    readonly onboardingId: string;
  },
  form: FormData,
  dependencies: Photo3PersistentDependencies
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

  const binding: Photo3BatchBinding = {
    acquisitionId: randomUUID(),
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId
  };

  const intents: Photo3UploadIntent[] =
    parsed.validation.evidence.map(evidence => ({
      pose: evidence.pose,
      artifactId: `artifact_${randomUUID()}`,
      blobReference:
        `hbce-private/photo-evidence/${randomUUID()}`,
      sha256: evidence.sha256,
      mimeType: evidence.mimeType,
      sizeBytes: evidence.sizeBytes
    }));

  let stage = "BEGIN_ACQUISITION";
  let batchConfirmed = false;

  try {
    await dependencies.acquisitions.begin(
      binding,
      true
    );

    batchConfirmed = true;

    stage = "REGISTER_INTENTS";

    await dependencies.intents.registerBatch(
      binding,
      intents
    );

    for (const photo of parsed.photos) {
      const intent = intents.find(
        item => item.pose === photo.pose
      );

      if (!intent) {
        throw new Error(
          "PHOTO3_UPLOAD_INTENT_MISSING"
        );
      }

      stage = `UPLOAD_${photo.pose}`;

      const artifact =
        await dependencies.blob.upload({
          subjectId: binding.subjectId,
          onboardingId: binding.onboardingId,
          artifactKind: "PHOTO_EVIDENCE",
          mimeType: intent.mimeType,
          body: photo.bytes,
          reservation: {
            artifactId: intent.artifactId,
            blobReference: intent.blobReference
          }
        });

      if (
        artifact.artifactId !==
          intent.artifactId ||
        artifact.blobReference !==
          intent.blobReference ||
        artifact.subjectId !==
          binding.subjectId ||
        artifact.onboardingId !==
          binding.onboardingId ||
        artifact.artifactKind !==
          "PHOTO_EVIDENCE" ||
        artifact.sha256 !== intent.sha256 ||
        artifact.mimeType !== intent.mimeType ||
        artifact.sizeBytes !== intent.sizeBytes
      ) {
        throw new Error(
          "PHOTO3_ARTIFACT_INTENT_MISMATCH"
        );
      }

      stage = `REGISTER_${photo.pose}`;

      const registered =
        await dependencies.metadata.insert(
          artifact
        );

      if (
        registered.artifactId !== intent.artifactId ||
        registered.blobReference !== intent.blobReference ||
        registered.subjectId !== binding.subjectId ||
        registered.onboardingId !== binding.onboardingId ||
        registered.artifactKind !== "PHOTO_EVIDENCE" ||
        registered.sha256 !== intent.sha256 ||
        registered.mimeType !== intent.mimeType ||
        registered.sizeBytes !== intent.sizeBytes
      ) {
        throw new Error(
          "PHOTO3_REGISTERED_METADATA_MISMATCH"
        );
      }

      stage = `LINK_${photo.pose}`;

      await dependencies.acquisitions.linkArtifact({
        ...binding,
        artifactId: artifact.artifactId,
        pose: photo.pose
      });
    }

    stage = "COMPLETE_ACQUISITION";

    await dependencies.acquisitions.finish(
      binding,
      "COMPLETE"
    );

    return {
      acquisitionId: binding.acquisitionId,
      custodyStatus: "COMPLETE",
      evidencePersisted: true,
      verificationStatus:
        "MANUAL_REVIEW_REQUIRED",
      livenessVerified: false,
      jokerC2AccessStatus: "denied"
    } as const;

  } catch (error) {
    let reconciliationRecorded = false;

    if (batchConfirmed) {
      try {
        await dependencies.acquisitions.finish(
          binding,
          "RECONCILIATION_REQUIRED"
        );

        reconciliationRecorded = true;
      } catch {
        // Outcome remains uncertain.
        // Do not delete or overwrite artifacts.
      }
    }

    throw new Photo3PersistentCustodyError(
      binding.acquisitionId,
      stage,
      error,
      reconciliationRecorded
    );
  }
}
