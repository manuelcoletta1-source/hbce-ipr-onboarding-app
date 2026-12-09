import { describe, expect, it, vi } from "vitest";

import {
  ensureIprV4ContactCustody,
  type IprV4CustodyDependencies
} from "../lib/server/ipr-v4-contact-custody-service";

import {
  buildIprV4ContactSource
} from "../lib/server/ipr-v4-contact-source";

import type {
  PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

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

function harness() {
  let stored: Uint8Array | null = null;

  let registered: PrivateArtifactMetadata | null = null;

  const readEvidence =
    vi.fn<IprV4CustodyDependencies["readEvidence"]>()
      .mockResolvedValue(evidence);

  const find =
    vi.fn<IprV4CustodyDependencies["find"]>(
      async () => registered
    );

  const insert =
    vi.fn<IprV4CustodyDependencies["insert"]>(
      async metadata => {
        registered = metadata;
        return metadata;
      }
    );

  const readBlob =
    vi.fn<IprV4CustodyDependencies["readBlob"]>(
      async () => stored
    );

  const createBlob =
    vi.fn<IprV4CustodyDependencies["createBlob"]>(
      async (_pathname, bytes) => {
        stored = new Uint8Array(bytes);
      }
    );

  const deps = {
    readEvidence,
    find,
    insert,
    readBlob,
    createBlob
  } satisfies IprV4CustodyDependencies;

  return {
    deps,
    setStored(value: Uint8Array | null) {
      stored = value;
    },
    setRegistered(value: PrivateArtifactMetadata | null) {
      registered = value;
    }
  };
}

describe("IPR V4 idempotent source custody", () => {
  it("writes and verifies exact source bytes", async () => {
    const h = harness();

    const result =
      await ensureIprV4ContactCustody(
        authority,
        h.deps
      );

    expect(result.certificate_issued).toBe(false);
    expect(result.authorization_granted).toBe(false);

    expect(result.artifact.sha256)
      .toBe(result.source_digest.value);

    expect(h.deps.createBlob)
      .toHaveBeenCalledTimes(1);

    expect(h.deps.insert)
      .toHaveBeenCalledTimes(1);

    expect(result.artifact.blobReference)
      .not.toContain(authority.subjectId);

    expect(result.artifact.blobReference)
      .not.toContain(authority.sessionId);
  });

  it("reuses custody without duplicate writes", async () => {
    const h = harness();

    const first =
      await ensureIprV4ContactCustody(
        authority,
        h.deps
      );

    const second =
      await ensureIprV4ContactCustody(
        authority,
        h.deps
      );

    expect(first).toEqual(second);

    expect(h.deps.createBlob)
      .toHaveBeenCalledTimes(1);

    expect(h.deps.insert)
      .toHaveBeenCalledTimes(1);
  });

  it("recovers a lost Blob write response", async () => {
    const h = harness();

    h.deps.createBlob.mockImplementation(
      async (_path, bytes) => {
        h.setStored(bytes);

        throw new Error("synthetic response loss");
      }
    );

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).resolves.toMatchObject({
      certificate_issued: false
    });

    expect(h.deps.insert)
      .toHaveBeenCalledTimes(1);
  });

  it("recovers a lost database commit response", async () => {
    const h = harness();

    h.deps.insert.mockImplementation(
      async metadata => {
        h.setRegistered(metadata);

        throw new Error("synthetic response loss");
      }
    );

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).resolves.toMatchObject({
      authorization_granted: false
    });
  });

  it("reconciles an existing unregistered original", async () => {
    const h = harness();

    const source = buildIprV4ContactSource(
      authority,
      evidence
    );

    if (!source) {
      throw new Error("Missing synthetic source");
    }

    h.setStored(source.bytes);

    await ensureIprV4ContactCustody(
      authority,
      h.deps
    );

    expect(h.deps.createBlob)
      .not.toHaveBeenCalled();

    expect(h.deps.insert)
      .toHaveBeenCalledTimes(1);
  });

  it("rejects inconsistent stored bytes", async () => {
    const h = harness();

    h.setStored(new Uint8Array([0, 1, 2]));

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.createBlob)
      .not.toHaveBeenCalled();

    expect(h.deps.insert)
      .not.toHaveBeenCalled();
  });

  it("does not recreate a missing registered original", async () => {
    const h = harness();

    await ensureIprV4ContactCustody(
      authority,
      h.deps
    );

    h.setStored(null);

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.createBlob)
      .toHaveBeenCalledTimes(1);
  });

  it("denies writes without verified contact authority", async () => {
    const h = harness();

    await expect(
      ensureIprV4ContactCustody(
        {
          ...authority,
          issuedState: "STARTED"
        },
        h.deps
      )
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.readEvidence)
      .not.toHaveBeenCalled();

    expect(h.deps.createBlob)
      .not.toHaveBeenCalled();
  });

  it("denies writes without persistent evidence", async () => {
    const h = harness();

    h.deps.readEvidence.mockResolvedValue(null);

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.createBlob)
      .not.toHaveBeenCalled();
  });

  it("stops when evidence becomes unavailable", async () => {
    const h = harness();

    h.deps.readEvidence
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(null);

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.createBlob)
      .not.toHaveBeenCalled();

    expect(h.deps.insert)
      .not.toHaveBeenCalled();
  });

  it("fails closed on an unconfirmed database write", async () => {
    const h = harness();

    h.deps.insert.mockRejectedValue(
      new Error("synthetic database failure")
    );

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");

    expect(h.deps.createBlob)
      .toHaveBeenCalledTimes(1);

    // Retry reconciles the already stored original.
    h.deps.insert.mockImplementation(
      async metadata => {
        h.setRegistered(metadata);
        return metadata;
      }
    );

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).resolves.toMatchObject({
      certificate_issued: false
    });

    expect(h.deps.createBlob)
      .toHaveBeenCalledTimes(1);
  });

  it("rejects conflicting registered metadata", async () => {
    const h = harness();

    const result =
      await ensureIprV4ContactCustody(
        authority,
        h.deps
      );

    h.setRegistered({
      ...result.artifact,
      subjectId: "sub_other"
    });

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow("IPR_V4_SOURCE_CUSTODY_HOLD");
  });

  it("does not expose provider failure details", async () => {
    const h = harness();

    h.deps.find.mockRejectedValue(
      new Error("synthetic private provider detail")
    );

    await expect(
      ensureIprV4ContactCustody(authority, h.deps)
    ).rejects.toThrow(
      /^IPR_V4_SOURCE_CUSTODY_HOLD$/
    );
  });
});
