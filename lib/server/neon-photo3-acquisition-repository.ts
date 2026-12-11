import "server-only";

import { neon } from "@neondatabase/serverless";

import type {
  PrivateArtifactQueryExecutor
} from "./neon-private-artifact-repository";

import type {
  Photo3Pose
} from "./photo3-validator";

export type Photo3BatchBinding = {
  protocolVersion?: "HBCE-PHOTO3-v2.0";
  acquisitionId: string;
  subjectId: string;
  onboardingId: string;
};

export type Photo3ArtifactLink =
  Photo3BatchBinding & {
    artifactId: string;
    pose: Photo3Pose;
  };

export type Photo3TerminalStatus =
  | "COMPLETE"
  | "FAILED"
  | "RECONCILIATION_REQUIRED";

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
    throw new Error("PHOTO3_DATABASE_URL_MISSING");
  }

  const sql = neon(connectionString);

  defaultExecutor = async (query, parameters) =>
    await sql.query(query, [...parameters]);

  return defaultExecutor;
}

function bindingParameters(
  binding: Photo3BatchBinding
) {
  const values = [
    binding.acquisitionId,
    binding.onboardingId,
    binding.subjectId
  ];

  if (
    values.some(
      value =>
        typeof value !== "string" ||
        !value.trim()
    )
  ) {
    throw new Error("PHOTO3_BINDING_INVALID");
  }

  return values;
}

export class NeonPhoto3AcquisitionRepository {
  constructor(
    private readonly executor:
      PrivateArtifactQueryExecutor =
        (...args) => getDefaultExecutor()(...args)
  ) {}

  async begin(
    binding: Photo3BatchBinding,
    consent: boolean
  ): Promise<void> {
    if (consent !== true) {
      throw new Error("PHOTO3_CONSENT_REQUIRED");
    }

    const rows = await this.executor(
      `
      INSERT INTO hbce_photo3_acquisitions (
        acquisition_id,
        onboarding_id,
        subject_id,
        consent
        ${binding.protocolVersion ? ", protocol_version" : ""}
      )
      VALUES ($1, $2, $3, true
        ${binding.protocolVersion
          ? ", 'HBCE-PHOTO3-v2.0'"
          : ""}
      )
      RETURNING acquisition_id, status
      `,
      bindingParameters(binding)
    );

    if (
      rows.length !== 1 ||
      rows[0]?.acquisition_id !==
        binding.acquisitionId ||
      rows[0]?.status !== "STAGING"
    ) {
      throw new Error("PHOTO3_BEGIN_FAILED");
    }
  }

  async linkArtifact(
    input: Photo3ArtifactLink
  ): Promise<void> {
    if (
      !["FRONT", "LEFT", "RIGHT"].includes(
        input.pose
      ) ||
      !input.artifactId.trim()
    ) {
      throw new Error("PHOTO3_LINK_INVALID");
    }

    const rows = await this.executor(
      `
      INSERT INTO hbce_photo3_acquisition_artifacts (
        acquisition_id,
        onboarding_id,
        subject_id,
        artifact_id,
        pose
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING acquisition_id, artifact_id, pose
      `,
      [
        ...bindingParameters(input),
        input.artifactId,
        input.pose
      ]
    );

    if (
      rows.length !== 1 ||
      rows[0]?.acquisition_id !==
        input.acquisitionId ||
      rows[0]?.artifact_id !== input.artifactId ||
      rows[0]?.pose !== input.pose
    ) {
      throw new Error("PHOTO3_LINK_FAILED");
    }
  }

  async finish(
    binding: Photo3BatchBinding,
    status: Photo3TerminalStatus
  ): Promise<void> {
    if (
      ![
        "COMPLETE",
        "FAILED",
        "RECONCILIATION_REQUIRED"
      ].includes(status)
    ) {
      throw new Error("PHOTO3_STATUS_INVALID");
    }

    const rows = await this.executor(
      `
      UPDATE hbce_photo3_acquisitions
      SET
        status = $4,
        completed_at = CASE
          WHEN $4 = 'COMPLETE' THEN now()
          ELSE NULL
        END
      WHERE acquisition_id = $1
        AND onboarding_id = $2
        AND subject_id = $3
        AND status = 'STAGING'
      RETURNING acquisition_id, status
      `,
      [
        ...bindingParameters(binding),
        status
      ]
    );

    if (
      rows.length !== 1 ||
      rows[0]?.acquisition_id !==
        binding.acquisitionId ||
      rows[0]?.status !== status
    ) {
      throw new Error("PHOTO3_FINISH_FAILED");
    }
  }
}

export function createNeonPhoto3AcquisitionRepository(
  executor?: PrivateArtifactQueryExecutor
) {
  return new NeonPhoto3AcquisitionRepository(
    executor
  );
}
