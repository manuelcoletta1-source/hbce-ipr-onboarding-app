import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

import {
  prepareIprV4ContactCustody,
  verifyIprV4ContactCustody,
  CONTACT_SOURCE_KIND
} from "../lib/server/ipr-v4-contact-custody";

import {
  buildIprV4ContactSource
} from "../lib/server/ipr-v4-contact-source";

import {
  PRIVATE_ARTIFACT_KINDS,
  PrivateBlobArtifactStore,
  type PrivateBlobOperations,
  type PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

import {
  PrivateArtifactStorageOrchestrator
} from "../lib/server/private-artifact-storage-orchestrator";

import type {
  PrivateArtifactMetadataRepository
} from "../lib/server/neon-private-artifact-repository";

const authority = {
  sessionId: "session_synthetic",
  onboardingId: "onb_synthetic",
  subjectId: "sub_synthetic",
  issuedState: "CONTACT_VERIFIED" as const
};

const evidence = {
  emailEventHash: "a".repeat(64),
  phoneEventHash: "b".repeat(64),
  contactEventHash: "c".repeat(64),
  rotationEventHash: "d".repeat(64),
  genesisEventHash: "e".repeat(64)
};

function fixture() {
  const source = buildIprV4ContactSource(
    authority,
    evidence
  );

  if (!source) {
    throw new Error("Missing synthetic source");
  }

  const metadata: PrivateArtifactMetadata = {
    artifactId: "artifact_synthetic",
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    artifactKind: CONTACT_SOURCE_KIND,
    blobReference:
      "hbce-private/ipr-v4-contact-source/synthetic",
    sha256: source.source_digest.value,
    mimeType: "application/json",
    sizeBytes: source.bytes.length,
    createdAt: "2026-12-09T19:24:57.000Z"
  };

  return {
    source,
    metadata
  };
}

describe("IPR V4 contact source custody", () => {
  it("uses a separate source artifact kind", () => {
    expect(PRIVATE_ARTIFACT_KINDS)
      .toContain(CONTACT_SOURCE_KIND);

    expect(CONTACT_SOURCE_KIND)
      .not.toBe("PHASE_CERTIFICATE");
  });

  it("prepares exact source bytes without issuance", () => {
    const prepared = prepareIprV4ContactCustody(
      authority,
      evidence
    );

    const { source } = fixture();

    expect(prepared?.input.body)
      .toEqual(new Uint8Array(source.bytes));

    expect(prepared?.source_digest)
      .toEqual(source.source_digest);

    expect(prepared?.certificate_issued)
      .toBe(false);

    expect(prepared?.authorization_granted)
      .toBe(false);
  });

  it("rejects incomplete contact authority", () => {
    expect(
      prepareIprV4ContactCustody(
        {
          ...authority,
          issuedState: "STARTED"
        },
        evidence
      )
    ).toBeNull();
  });

  it("verifies actual source bytes and metadata", () => {
    const { source, metadata } = fixture();

    expect(
      verifyIprV4ContactCustody(
        authority,
        evidence,
        metadata,
        source.bytes
      )
    ).toBe(true);
  });

  it("rejects altered bytes", () => {
    const { source, metadata } = fixture();

    const changed = Buffer.from(source.bytes);
    changed.writeUInt8(0, 0);

    expect(
      verifyIprV4ContactCustody(
        authority,
        evidence,
        metadata,
        changed
      )
    ).toBe(false);
  });

  it.each([
    { subjectId: "sub_other" },
    { onboardingId: "onb_other" },
    { sha256: "f".repeat(64) },
    { mimeType: "text/plain" },
    { sizeBytes: 0 },
    { blobReference: "https://public.example/file" }
  ])("rejects incompatible custody metadata", (overrides) => {
    const { source, metadata } = fixture();

    expect(
      verifyIprV4ContactCustody(
        authority,
        evidence,
        { ...metadata, ...overrides },
        source.bytes
      )
    ).toBe(false);
  });

  it("rejects a different source evidence set", () => {
    const { source, metadata } = fixture();

    expect(
      verifyIprV4ContactCustody(
        authority,
        {
          ...evidence,
          emailEventHash: "f".repeat(64)
        },
        metadata,
        source.bytes
      )
    ).toBe(false);
  });

  it("integrates with existing private Blob and Neon adapters", async () => {
    const prepared = prepareIprV4ContactCustody(
      authority,
      evidence
    );

    if (!prepared) {
      throw new Error("Missing synthetic source");
    }

    const { source } = fixture();

    let received: Uint8Array | undefined;

    const put = vi.fn<PrivateBlobOperations["put"]>();

    put.mockImplementation(async (pathname, body, options) => {
      expect(options.access).toBe("private");

      expect(pathname).not.toContain(authority.subjectId);
      expect(pathname).not.toContain(authority.onboardingId);

      received = new Uint8Array(
        await body.arrayBuffer()
      );

      return {
        pathname,
        url: "https://synthetic.invalid/blob",
        downloadUrl: "https://synthetic.invalid/download",
        etag: "synthetic",
        contentType: "application/json",
        contentDisposition: "inline"
      };
    });

    const store = new PrivateBlobArtifactStore({
      put,
      get: vi.fn<PrivateBlobOperations["get"]>(),
      del: vi.fn<PrivateBlobOperations["del"]>()
    });

    const repository: PrivateArtifactMetadataRepository = {
      insert: vi.fn(async metadata => metadata),
      getAuthorized: vi.fn()
    };

    const storage = new PrivateArtifactStorageOrchestrator(
      store,
      repository
    );

    const metadata = await storage.uploadAndRegister(
      prepared.input
    );

    expect(received)
      .toEqual(new Uint8Array(source.bytes));

    expect(repository.insert)
      .toHaveBeenCalledTimes(1);

    if (!received) {
      throw new Error("Missing synthetic stored bytes");
    }

    expect(
      verifyIprV4ContactCustody(
        authority,
        evidence,
        metadata,
        received
      )
    ).toBe(true);

    expect(metadata).not.toHaveProperty("url");
    expect(metadata).not.toHaveProperty("downloadUrl");
  });

  it("preserves the existing artifact vocabulary", () => {
    const migration = readFileSync(
      "db/migrations/0007_ipr_v4_contact_source_custody.sql",
      "utf8"
    );

    for (const kind of PRIVATE_ARTIFACT_KINDS) {
      expect(migration).toContain(`'${kind}'`);
    }

    expect(migration)
      .toContain("CREATE UNIQUE INDEX");

    expect(migration)
      .toContain("size_bytes BETWEEN 1 AND 4096");

    expect(migration)
      .not.toMatch(/\bDROP TABLE\b|\bTRUNCATE\b|\bDELETE FROM\b/i);
  });
});
