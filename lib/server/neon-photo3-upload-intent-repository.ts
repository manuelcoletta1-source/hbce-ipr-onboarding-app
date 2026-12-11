import "server-only";

import { neon } from "@neondatabase/serverless";

import type {
  PrivateArtifactQueryExecutor
} from "./neon-private-artifact-repository";

import type {
  Photo3BatchBinding
} from "./neon-photo3-acquisition-repository";

import type {
  Photo3Pose
} from "./photo3-validator";

export type Photo3UploadIntent = {
  readonly pose: Photo3Pose;
  readonly artifactId: string;
  readonly blobReference: string;
  readonly sha256: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly custodyKeyId?: string;
  readonly originalMimeType?: string;
};

let defaultExecutor:
  PrivateArtifactQueryExecutor | null = null;

function getDefaultExecutor():
  PrivateArtifactQueryExecutor {
  if (defaultExecutor) {
    return defaultExecutor;
  }

  const connectionString =
    process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      "PHOTO3_DATABASE_URL_MISSING"
    );
  }

  const sql = neon(connectionString);

  defaultExecutor =
    async (query, parameters) =>
      await sql.query(
        query,
        [...parameters]
      );

  return defaultExecutor;
}

export class NeonPhoto3UploadIntentRepository {
  constructor(
    private readonly executor:
      PrivateArtifactQueryExecutor =
        (...args) =>
          getDefaultExecutor()(...args)
  ) {}

  async registerBatch(
    binding: Photo3BatchBinding,
    intents: readonly Photo3UploadIntent[]
  ): Promise<void> {
    if (
      !binding.acquisitionId.trim() ||
      !binding.subjectId.trim() ||
      !binding.onboardingId.trim()
    ) {
      throw new Error(
        "PHOTO3_BINDING_INVALID"
      );
    }

    if (
      intents.length !== 3 ||
      new Set(
        intents.map(i => i.pose)
      ).size !== 3 ||
      new Set(
        intents.map(i => i.sha256)
      ).size !== 3 ||
      new Set(
        intents.map(i => i.artifactId)
      ).size !== 3 ||
      new Set(
        intents.map(i => i.blobReference)
      ).size !== 3
    ) {
      throw new Error(
        "PHOTO3_INTENT_BATCH_INVALID"
      );
    }

    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    const prefix =
      "hbce-private/photo-evidence/";

    const encrypted =
      binding.protocolVersion === "HBCE-PHOTO3-v2.0";

    for (const intent of intents) {
      if (
        !["FRONT","LEFT","RIGHT"]
          .includes(intent.pose) ||
        !/^[0-9a-f]{64}$/
          .test(intent.sha256) ||
        (encrypted
          ? intent.mimeType !== "application/octet-stream" ||
            !intent.custodyKeyId ||
            !/^[A-Za-z0-9._:-]{1,160}$/.test(intent.custodyKeyId) ||
            !["image/jpeg","image/png"].includes(
              intent.originalMimeType ?? ""
            )
          : !["image/jpeg","image/png"].includes(intent.mimeType) ||
            intent.custodyKeyId !== undefined ||
            intent.originalMimeType !== undefined) ||
        !Number.isSafeInteger(
          intent.sizeBytes
        ) ||
        intent.sizeBytes < (encrypted ? 39 : 1) ||
        intent.sizeBytes > (encrypted ? 1048614 : 1048576) ||
        !intent.artifactId
          .startsWith("artifact_") ||
        !uuid.test(
          intent.artifactId.slice(9)
        ) ||
        !intent.blobReference
          .startsWith(prefix) ||
        !uuid.test(
          intent.blobReference.slice(
            prefix.length
          )
        )
      ) {
        throw new Error(
          "PHOTO3_INTENT_INVALID"
        );
      }
    }

    const rows = await this.executor(
      `
      INSERT INTO hbce_photo3_upload_intents (
        acquisition_id,
        onboarding_id,
        subject_id,
        pose,
        artifact_id,
        blob_reference,
        sha256,
        mime_type,
        size_bytes,
        custody_key_id,
        original_mime_type
      )
      SELECT
        $1,
        $2,
        $3,
        i.pose,
        i.artifact_id,
        i.blob_reference,
        i.sha256,
        i.mime_type,
        i.size_bytes,
        i.custody_key_id,
        i.original_mime_type
      FROM jsonb_to_recordset(
        $4::jsonb
      ) AS i(
        pose text,
        artifact_id text,
        blob_reference text,
        sha256 text,
        mime_type text,
        size_bytes bigint,
        custody_key_id text,
        original_mime_type text
      )
      RETURNING
        acquisition_id,
        onboarding_id,
        subject_id,
        pose,
        artifact_id,
        blob_reference,
        sha256,
        mime_type,
        size_bytes,
        custody_key_id,
        original_mime_type
      `,
      [
        binding.acquisitionId,
        binding.onboardingId,
        binding.subjectId,
        JSON.stringify(
          intents.map(i => ({
            pose: i.pose,
            artifact_id: i.artifactId,
            blob_reference:
              i.blobReference,
            sha256: i.sha256,
            mime_type: i.mimeType,
            size_bytes: i.sizeBytes,
            custody_key_id: i.custodyKeyId ?? null,
            original_mime_type: i.originalMimeType ?? null
          }))
        )
      ]
    );

    if (
      rows.length !== 3 ||
      new Set(
        rows.map(row => row.pose)
      ).size !== 3 ||
      !intents.every(intent =>
        rows.some(row =>
          row.acquisition_id ===
            binding.acquisitionId &&
          row.onboarding_id ===
            binding.onboardingId &&
          row.subject_id ===
            binding.subjectId &&
          row.pose === intent.pose &&
          row.artifact_id ===
            intent.artifactId &&
          row.blob_reference ===
            intent.blobReference &&
          row.sha256 ===
            intent.sha256 &&
          row.mime_type ===
            intent.mimeType &&
          String(row.size_bytes) ===
            String(intent.sizeBytes) &&
          (row.custody_key_id ?? null) ===
            (intent.custodyKeyId ?? null) &&
          (row.original_mime_type ?? null) ===
            (intent.originalMimeType ?? null)
        )
      )
    ) {
      throw new Error(
        "PHOTO3_INTENT_REGISTRATION_UNCONFIRMED"
      );
    }
  }
}

export function createNeonPhoto3UploadIntentRepository(
  executor?: PrivateArtifactQueryExecutor
) {
  return new NeonPhoto3UploadIntentRepository(
    executor
  );
}
