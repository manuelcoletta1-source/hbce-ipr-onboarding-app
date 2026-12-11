import "server-only";

import { randomUUID } from "node:crypto";

import {
  sealPhoto3Evidence
} from "./photo3-encrypted-envelope";

import {
  isV4CertificateChainEnabled,
  resolveProductionGate01Authority
} from "./ipr-production-gate01-authority";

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
  dependencies: Photo3PersistentDependencies,
  testEncryption?: { keyId: string; root: Buffer }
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


  const production =
    process.env.VERCEL_ENV === "production";

  if (production && !isV4CertificateChainEnabled()) {
    throw new Error("PHOTO3_PRODUCTION_HOLD");
  }

  const configured = production
    ? resolveProductionGate01Authority()
    : null;

  const encryption = configured
    ? {
        keyId: configured.custodyKeyId,
        root: Buffer.from(configured.custodyKeyHex, "hex")
      }
    : testEncryption;

  const binding: Photo3BatchBinding = {
    acquisitionId: randomUUID(),
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    ...(encryption
      ? { protocolVersion: "HBCE-PHOTO3-v2.0" as const }
      : {})
  };

  let prepared: {
    intent: Photo3UploadIntent;
    body: Uint8Array;
  }[];

  try {
    prepared = parsed.photos.map(photo => {
      const evidence = parsed.validation.evidence.find(
        e => e.pose === photo.pose
      );

      if (!evidence) {
        throw new Error("PHOTO3_EVIDENCE_MISSING");
      }

      const artifactId = `artifact_${randomUUID()}`;

      const envelope = encryption
        ? sealPhoto3Evidence(
            photo.bytes,
            {
              ...binding,
              artifactId,
              keyId: encryption.keyId,
              pose: photo.pose,
              mimeType: evidence.mimeType
            },
            encryption.root
          )
        : null;

      return {
        intent: {
          pose: photo.pose,
          artifactId,
          blobReference:
            `hbce-private/photo-evidence/${randomUUID()}`,
          sha256: envelope?.sha256 ?? evidence.sha256,
          mimeType: envelope?.mimeType ?? evidence.mimeType,
          sizeBytes: envelope?.sizeBytes ?? evidence.sizeBytes,
          ...(encryption ? {
            custodyKeyId: encryption.keyId,
            originalMimeType: evidence.mimeType
          } : {})
        },
        body: envelope?.body ?? photo.bytes
      };
    });
  } finally {
    if (configured) encryption?.root.fill(0);
    if (encryption) {
      for (const photo of parsed.photos) photo.bytes.fill(0);
    }
  }

  const intents = prepared.map(item => item.intent);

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

    for (const { intent, body } of prepared) {
      stage = `UPLOAD_${intent.pose}`;

      const artifact =
        await dependencies.blob.upload({
          subjectId: binding.subjectId,
          onboardingId: binding.onboardingId,
          artifactKind: "PHOTO_EVIDENCE",
          mimeType: intent.mimeType,
          body,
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

      stage = `REGISTER_${intent.pose}`;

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

      stage = `LINK_${intent.pose}`;

      await dependencies.acquisitions.linkArtifact({
        ...binding,
        artifactId: artifact.artifactId,
        pose: intent.pose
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
