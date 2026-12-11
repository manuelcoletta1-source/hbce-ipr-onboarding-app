import "server-only";

import { createHash } from "node:crypto";

import {
  openPhoto3Evidence
} from "./photo3-encrypted-envelope";

import {
  validatePhoto3Images
} from "./photo3-image-decoder";

import {
  verifyTrustedGateChain,
  type TrustedIssuer
} from "./ipr-production-chain-trust";

import type {
  SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import type {
  Photo3Pose
} from "./photo3-validator";

export type Photo3ReviewScope = {
  requestId: string;
  subjectId: string;
  onboardingId: string;
  acquisitionId: string;
  certificate04Sha256: string;
};

export type Photo3RecoveryArtifact = {
  pose: Photo3Pose;
  artifactId: string;
  blobReference: string;
  sha256: string;
  sizeBytes: number;
  custodyKeyId: string;
  originalMimeType: string;
};

export type Photo3RecoveryBundle = {
  protocolVersion: "HBCE-PHOTO3-v2.0";
  subjectId: string;
  onboardingId: string;
  acquisitionId: string;
  status: "COMPLETE";
  consent: true;
  artifacts: readonly Photo3RecoveryArtifact[];
  chain: readonly SignedGateCertificate[];
};

export type Photo3RecoveredImage = {
  pose: Photo3Pose;
  mimeType: string;
  bytes: Buffer;
};

export type Photo3RecoveryDependencies = {
  // Trusted server-side adapters only.
  consumeReviewMandate(
    scope: Photo3ReviewScope
  ): Promise<boolean>;

  revalidateReviewAuthority(
    scope: Photo3ReviewScope
  ): Promise<boolean>;

  loadCanonicalBundle(
    scope: Photo3ReviewScope
  ): Promise<Photo3RecoveryBundle>;

  loadTrustedIssuers():
    Promise<readonly TrustedIssuer[]>;

  readPrivateEnvelope(
    artifact: Photo3RecoveryArtifact,
    scope: Photo3ReviewScope
  ): Promise<ReadableStream<Uint8Array>>;

  // Returns an owned, disposable key buffer.
  loadCustodyKey(keyId: string): Promise<Buffer>;

  appendAudit(
    event: {
      scope: Photo3ReviewScope;
      status: "READ_REQUESTED" | "READ_VERIFIED";
    }
  ): Promise<void>;
};

function deny(): never {
  throw new Error("PHOTO3_RECOVERY_DENIED");
}

function digest(bytes: Uint8Array): string {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

async function readBounded(
  stream: ReadableStream<Uint8Array>,
  expected: number
): Promise<Buffer> {
  const reader = stream.getReader();
  const output = Buffer.alloc(expected);

  let size = 0;
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10000);

  try {
    while (true) {
      const part = await reader.read();

      if (timedOut) deny();
      if (part.done) break;

      if (
        size + part.value.byteLength > expected
      ) deny();

      output.set(part.value, size);
      size += part.value.byteLength;
    }

    if (size !== expected) deny();

    return output;
  } catch {
    output.fill(0);
    throw new Error("PHOTO3_RECOVERY_DENIED");
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function withRecoveredPhoto3(
  input: Photo3ReviewScope,
  deps: Photo3RecoveryDependencies,
  review: (
    images: readonly Photo3RecoveredImage[]
  ) => Promise<void>
): Promise<void> {
  const scope = Object.freeze({ ...input });
  const images: Photo3RecoveredImage[] = [];

  try {
    for (const id of [
      scope.requestId,
      scope.subjectId,
      scope.onboardingId,
      scope.acquisitionId
    ]) {
      if (!/^[A-Za-z0-9._:-]{1,160}$/.test(id)) {
        deny();
      }
    }

    if (
      !/^[0-9a-f]{64}$/.test(
        scope.certificate04Sha256
      )
    ) deny();

    if (
      await deps.consumeReviewMandate(scope)
        !== true
    ) deny();

    const bundle =
      await deps.loadCanonicalBundle(scope);

    if (
      bundle.protocolVersion !==
        "HBCE-PHOTO3-v2.0" ||
      bundle.status !== "COMPLETE" ||
      bundle.consent !== true ||
      bundle.subjectId !== scope.subjectId ||
      bundle.onboardingId !== scope.onboardingId ||
      bundle.acquisitionId !== scope.acquisitionId
    ) deny();

    const issuers =
      await deps.loadTrustedIssuers();

    if (!verifyTrustedGateChain(
      bundle.chain,
      issuers,
      {
        subjectId: scope.subjectId,
        onboardingId: scope.onboardingId,
        expectedGate: 4,
        environment: "PRODUCTION",
        evaluatedAt: new Date().toISOString()
      }
    )) deny();

    const cert04 = bundle.chain.at(-1);

    if (
      !cert04 ||
      cert04.payloadSha256 !==
        scope.certificate04Sha256
    ) deny();

    const artifacts = [...bundle.artifacts]
      .sort((a, b) => a.pose.localeCompare(b.pose));

    if (
      artifacts.length !== 3 ||
      artifacts.map(a => a.pose).join(",") !==
        "FRONT,LEFT,RIGHT" ||
      new Set(artifacts.map(a => a.sha256))
        .size !== 3 ||
      new Set(artifacts.map(a => a.artifactId))
        .size !== 3 ||
      new Set(artifacts.map(a => a.blobReference))
        .size !== 3
    ) deny();

    for (const a of artifacts) {
      if (
        !/^artifact_[0-9a-f-]{36}$/.test(
          a.artifactId
        ) ||
        !/^hbce-private\/photo-evidence\/[0-9a-f-]{36}$/
          .test(a.blobReference) ||
        !/^[0-9a-f]{64}$/.test(a.sha256) ||
        !/^[A-Za-z0-9._:-]{1,160}$/
          .test(a.custodyKeyId) ||
        !Number.isInteger(a.sizeBytes) ||
        a.sizeBytes < 39 ||
        a.sizeBytes > 1048614 ||
        !["image/jpeg", "image/png"]
          .includes(a.originalMimeType)
      ) deny();
    }

    const manifestSha256 = digest(
      Buffer.from(JSON.stringify({
        profile: "HBCE-PHOTO3-EVIDENCE-v2",
        acquisitionId: scope.acquisitionId,
        previousPayloadSha256:
          cert04.payload.previousPayloadSha256,
        artifacts: artifacts.map(a => ({
          pose: a.pose,
          artifactId: a.artifactId,
          sha256: a.sha256,
          custodyKeyId: a.custodyKeyId,
          originalMimeType: a.originalMimeType
        }))
      }), "utf8")
    );

    if (
      manifestSha256 !==
        cert04.payload.evidenceSha256
    ) deny();

    await deps.appendAudit({
      scope,
      status: "READ_REQUESTED"
    });

    for (const a of artifacts) {
      const body = await readBounded(
        await deps.readPrivateEnvelope(a, scope),
        a.sizeBytes
      );

      try {
        if (digest(body) !== a.sha256) deny();

        const key = await deps.loadCustodyKey(
          a.custodyKeyId
        );

        try {
          const bytes = openPhoto3Evidence(
            body,
            {
              keyId: a.custodyKeyId,
              subjectId: scope.subjectId,
              onboardingId: scope.onboardingId,
              acquisitionId: scope.acquisitionId,
              artifactId: a.artifactId,
              pose: a.pose,
              mimeType: a.originalMimeType
            },
            key
          );

          images.push({
            pose: a.pose,
            mimeType: a.originalMimeType,
            bytes
          });
        } finally {
          key.fill(0);
        }
      } finally {
        body.fill(0);
      }
    }

    await validatePhoto3Images(images, true);

    if (
      await deps.revalidateReviewAuthority(scope)
        !== true
    ) deny();

    await deps.appendAudit({
      scope,
      status: "READ_VERIFIED"
    });

    await review(images);

  } catch {
    throw new Error("PHOTO3_RECOVERY_DENIED");
  } finally {
    for (const image of images) {
      image.bytes.fill(0);
    }
  }
}
