import "server-only";

import { get, put } from "@vercel/blob";

import {
  createNeonPrivateArtifactMetadataRepository
} from "@/lib/server/neon-private-artifact-repository";

import {
  readIprV4ContactEvidence,
  type IprV4ContactEvidence
} from "@/lib/server/ipr-v4-contact-evidence";

import {
  buildIprV4ContactSource
} from "@/lib/server/ipr-v4-contact-source";

import {
  verifyIprV4ContactCustody,
  CONTACT_SOURCE_KIND,
  CONTACT_SOURCE_MAX_BYTES
} from "@/lib/server/ipr-v4-contact-custody";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

import type {
  PrivateArtifactMetadata
} from "@/lib/server/private-blob-artifact-store";

export type IprV4CustodyDependencies = {
  readEvidence(
    authority: OnboardingSessionAuthority
  ): Promise<IprV4ContactEvidence | null>;

  find(
    pathname: string,
    subjectId: string,
    onboardingId: string
  ): Promise<PrivateArtifactMetadata | null>;

  insert(
    metadata: PrivateArtifactMetadata
  ): Promise<PrivateArtifactMetadata>;

  readBlob(
    pathname: string
  ): Promise<Uint8Array | null>;

  createBlob(
    pathname: string,
    bytes: Uint8Array
  ): Promise<void>;
};

function hold(): never {
  throw new Error("IPR_V4_SOURCE_CUSTODY_HOLD");
}

/**
 * Internal service only.
 *
 * The caller must establish fresh server-side authority
 * and receive separate authorization for custody writes.
 *
 * No certificate issuance, runtime access or public
 * endpoint is implemented here.
 */

export async function ensureIprV4ContactCustody(
  authority: OnboardingSessionAuthority,
  dependencies: IprV4CustodyDependencies
) {
  try {
    if (
      authority.issuedState !== "CONTACT_VERIFIED"
    ) {
      return hold();
    }

    const evidence =
      await dependencies.readEvidence(authority);

    if (!evidence) return hold();

    const source =
      buildIprV4ContactSource(authority, evidence);

    if (
      !source ||
      source.bytes.length === 0 ||
      source.bytes.length > CONTACT_SOURCE_MAX_BYTES
    ) {
      return hold();
    }

    const digest = source.source_digest.value;

    const pathname =
      "hbce-private/ipr-v4-contact-source/" +
      digest + ".json";

    const artifactId =
      "artifact_v4_" + digest;

    const find = () =>
      dependencies.find(
        pathname,
        authority.subjectId,
        authority.onboardingId
      );

    const assertEvidenceCurrent = async () => {
      const current =
        await dependencies.readEvidence(authority);

      if (!current) return hold();

      const currentSource =
        buildIprV4ContactSource(authority, current);

      if (
        !currentSource ||
        !currentSource.bytes.equals(source.bytes)
      ) {
        return hold();
      }
    };

    let metadata = await find();

    let bytes =
      await dependencies.readBlob(pathname);

    if (!bytes) {
      // A missing registered original is an incident.
      // Do not silently recreate or overwrite it.

      if (metadata) return hold();

      await assertEvidenceCurrent();

      try {
        await dependencies.createBlob(
          pathname,
          new Uint8Array(source.bytes)
        );
      } catch {
        // The provider may have completed the write
        // before losing its response.
        // Reconcile by reading the exact same pathname.
      }

      bytes =
        await dependencies.readBlob(pathname);
    }

    if (
      !bytes ||
      bytes.byteLength > CONTACT_SOURCE_MAX_BYTES ||
      !Buffer.from(bytes).equals(source.bytes)
    ) {
      return hold();
    }

    await assertEvidenceCurrent();

    if (!metadata) {
      const candidate: PrivateArtifactMetadata = {
        artifactId,
        subjectId: authority.subjectId,
        onboardingId: authority.onboardingId,
        artifactKind: CONTACT_SOURCE_KIND,
        blobReference: pathname,
        sha256: digest,
        mimeType: "application/json",
        sizeBytes: bytes.byteLength,
        createdAt: new Date().toISOString()
      };

      try {
        await dependencies.insert(candidate);
      } catch {
        // Do not delete the original.
        // The database commit outcome may be unknown.
      }

      metadata = await find();
    }

    if (
      !metadata ||
      metadata.artifactId !== artifactId ||
      metadata.blobReference !== pathname ||
      !verifyIprV4ContactCustody(
        authority,
        evidence,
        metadata,
        bytes
      )
    ) {
      return hold();
    }

    await assertEvidenceCurrent();

    return {
      artifact: metadata,
      source_digest: source.source_digest,
      certificate_issued: false,
      authorization_granted: false
    } as const;

  } catch {
    // No provider errors, identifiers or private
    // storage references are exposed in failures.
    return hold();
  }
}

export function createIprV4CustodyDependencies():
  IprV4CustodyDependencies {

  const repository =
    createNeonPrivateArtifactMetadataRepository();

  return {
    readEvidence: readIprV4ContactEvidence,

    find: (pathname, subjectId, onboardingId) =>
      repository.getAuthorized(
        pathname,
        subjectId,
        onboardingId
      ),

    insert: metadata =>
      repository.insert(metadata),

    async createBlob(pathname, bytes) {
      const copy =
        new Uint8Array(bytes.byteLength);

      copy.set(bytes);

      const body = new Blob(
        [copy.buffer],
        { type: "application/json" }
      );

      const result = await put(
        pathname,
        body,
        {
          access: "private",
          contentType: "application/json",
          addRandomSuffix: false,
          allowOverwrite: false
        }
      );

      if (result.pathname !== pathname) {
        return hold();
      }
    },

    async readBlob(pathname) {
      const result = await get(
        pathname,
        { access: "private" }
      );

      if (!result) return null;

      if (
        result.statusCode !== 200 ||
        !result.stream ||
        result.blob.pathname !== pathname ||
        result.blob.size < 1 ||
        result.blob.size > CONTACT_SOURCE_MAX_BYTES
      ) {
        return hold();
      }

      const reader = result.stream.getReader();

      const chunks: Uint8Array[] = [];

      let total = 0;

      try {
        while (true) {
          const chunk = await reader.read();

          if (chunk.done) break;

          total += chunk.value.byteLength;

          if (total > CONTACT_SOURCE_MAX_BYTES) {
            await reader.cancel();
            return hold();
          }

          chunks.push(chunk.value);
        }
      } finally {
        reader.releaseLock();
      }

      if (total !== result.blob.size) {
        return hold();
      }

      return Buffer.concat(chunks);
    }
  };
}
