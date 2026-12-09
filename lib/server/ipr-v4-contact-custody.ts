import "server-only";

import { createHash } from "node:crypto";

import {
  buildIprV4ContactSource
} from "@/lib/server/ipr-v4-contact-source";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

import type {
  IprV4ContactEvidence
} from "@/lib/server/ipr-v4-contact-evidence";

import type {
  PrivateArtifactMetadata,
  UploadPrivateArtifactInput
} from "@/lib/server/private-blob-artifact-store";

export const CONTACT_SOURCE_KIND =
  "IPR_V4_CONTACT_SOURCE" as const;

export const CONTACT_SOURCE_MAX_BYTES = 4096;

export function prepareIprV4ContactCustody(
  authority: OnboardingSessionAuthority,
  evidence: IprV4ContactEvidence
) {
  const source = buildIprV4ContactSource(
    authority,
    evidence
  );

  if (
    !source ||
    source.bytes.length === 0 ||
    source.bytes.length > CONTACT_SOURCE_MAX_BYTES
  ) {
    return null;
  }

  const input: UploadPrivateArtifactInput = {
    onboardingId: authority.onboardingId,
    subjectId: authority.subjectId,
    artifactKind: CONTACT_SOURCE_KIND,
    mimeType: "application/json",
    body: new Uint8Array(source.bytes)
  };

  return {
    input,
    source_digest: source.source_digest,
    certificate_issued: false,
    authorization_granted: false
  } as const;
}

/**
 * Compare actual stored bytes with the expected source.
 *
 * This verifies content and metadata consistency only.
 * It does not authorize storage or certificate issuance.
 */
export function verifyIprV4ContactCustody(
  authority: OnboardingSessionAuthority,
  evidence: IprV4ContactEvidence,
  metadata: PrivateArtifactMetadata,
  storedBytes: Uint8Array
): boolean {

  const source = buildIprV4ContactSource(
    authority,
    evidence
  );

  if (!source) return false;

  if (
    metadata.subjectId !== authority.subjectId ||
    metadata.onboardingId !== authority.onboardingId ||
    metadata.artifactKind !== CONTACT_SOURCE_KIND ||
    metadata.mimeType !== "application/json" ||
    metadata.artifactId.length === 0 ||
    !metadata.blobReference.startsWith(
      "hbce-private/ipr-v4-contact-source/"
    ) ||
    storedBytes.byteLength === 0 ||
    storedBytes.byteLength > CONTACT_SOURCE_MAX_BYTES ||
    metadata.sizeBytes !== storedBytes.byteLength ||
    source.bytes.length !== storedBytes.byteLength
  ) {
    return false;
  }

  const actual = Buffer.from(storedBytes);

  const actualDigest = createHash("sha256")
    .update(actual)
    .digest("hex");

  return (
    actual.equals(source.bytes) &&
    actualDigest === metadata.sha256 &&
    actualDigest === source.source_digest.value
  );
}
