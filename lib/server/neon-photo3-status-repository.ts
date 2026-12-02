import "server-only";

import { neon } from "@neondatabase/serverless";

import type {
  PrivateArtifactQueryExecutor
} from "./neon-private-artifact-repository";

export type Photo3ActiveStatus =
  | "STAGING"
  | "COMPLETE"
  | "RECONCILIATION_REQUIRED";

export type Photo3Status = {
  readonly acquisitionId: string;
  readonly status: Photo3ActiveStatus;
  readonly intentCount: number;
  readonly linkedCount: number;
  readonly verificationStatus:
    "MANUAL_REVIEW_REQUIRED";
  readonly livenessVerified: false;
  readonly jokerC2AccessStatus: "denied";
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
      await sql.query(query, [...parameters]);

  return defaultExecutor;
}

export class NeonPhoto3StatusRepository {
  constructor(
    private readonly executor:
      PrivateArtifactQueryExecutor =
        (...args) =>
          getDefaultExecutor()(...args)
  ) {}

  async getActive(
    authority: {
      readonly subjectId: string;
      readonly onboardingId: string;
    }
  ): Promise<Photo3Status | null> {
    if (
      !authority.subjectId.trim() ||
      !authority.onboardingId.trim()
    ) {
      throw new Error(
        "PHOTO3_AUTHORITY_BINDING_REQUIRED"
      );
    }

    const rows = await this.executor(
      `
      SELECT
        b.acquisition_id,
        b.subject_id,
        b.onboarding_id,
        b.status,
        b.verification_status,
        b.liveness_verified,
        (
          SELECT count(*)
          FROM hbce_photo3_upload_intents i
          WHERE i.acquisition_id = b.acquisition_id
            AND i.subject_id = b.subject_id
            AND i.onboarding_id = b.onboarding_id
        ) AS intent_count,
        (
          SELECT count(*)
          FROM hbce_photo3_acquisition_artifacts l
          JOIN hbce_photo3_upload_intents i
            ON i.acquisition_id = l.acquisition_id
            AND i.subject_id = l.subject_id
            AND i.onboarding_id = l.onboarding_id
            AND i.pose = l.pose
            AND i.artifact_id = l.artifact_id
          JOIN hbce_private_artifacts a
            ON a.artifact_id = i.artifact_id
            AND a.subject_id = i.subject_id
            AND a.onboarding_id = i.onboarding_id
            AND a.blob_reference = i.blob_reference
            AND a.sha256 = i.sha256
            AND a.mime_type = i.mime_type
            AND a.size_bytes = i.size_bytes
            AND a.artifact_kind = 'PHOTO_EVIDENCE'
          WHERE l.acquisition_id = b.acquisition_id
            AND l.subject_id = b.subject_id
            AND l.onboarding_id = b.onboarding_id
        ) AS linked_count
      FROM hbce_photo3_acquisitions b
      WHERE b.subject_id = $1
        AND b.onboarding_id = $2
        AND b.status IN (
          'STAGING',
          'COMPLETE',
          'RECONCILIATION_REQUIRED'
        )
      LIMIT 2
      `,
      [
        authority.subjectId,
        authority.onboardingId
      ]
    );

    if (rows.length === 0) {
      return null;
    }

    if (rows.length !== 1) {
      throw new Error(
        "PHOTO3_ACTIVE_BATCH_CONFLICT"
      );
    }

    const row = rows[0]!;

    const status = row.status;

    if (
      typeof row.acquisition_id !== "string" ||
      !row.acquisition_id.trim() ||
      row.subject_id !== authority.subjectId ||
      row.onboarding_id !== authority.onboardingId ||
      (
        status !== "STAGING" &&
        status !== "COMPLETE" &&
        status !== "RECONCILIATION_REQUIRED"
      ) ||
      row.verification_status !==
        "MANUAL_REVIEW_REQUIRED" ||
      row.liveness_verified !== false
    ) {
      throw new Error(
        "PHOTO3_STATUS_BINDING_INVALID"
      );
    }

    if (
      !/^[0-3]$/.test(String(row.intent_count)) ||
      !/^[0-3]$/.test(String(row.linked_count))
    ) {
      throw new Error(
        "PHOTO3_STATUS_COUNT_INVALID"
      );
    }

    const intentCount =
      Number(row.intent_count);

    const linkedCount =
      Number(row.linked_count);

    if (linkedCount > intentCount) {
      throw new Error(
        "PHOTO3_STATUS_COUNT_INVALID"
      );
    }

    if (
      status === "COMPLETE" &&
      (
        intentCount !== 3 ||
        linkedCount !== 3
      )
    ) {
      throw new Error(
        "PHOTO3_COMPLETE_EVIDENCE_INCONSISTENT"
      );
    }

    return {
      acquisitionId: row.acquisition_id,
      status,
      intentCount,
      linkedCount,
      verificationStatus:
        "MANUAL_REVIEW_REQUIRED",
      livenessVerified: false,
      jokerC2AccessStatus: "denied"
    };
  }
}

export function createNeonPhoto3StatusRepository(
  executor?: PrivateArtifactQueryExecutor
) {
  return new NeonPhoto3StatusRepository(
    executor
  );
}
