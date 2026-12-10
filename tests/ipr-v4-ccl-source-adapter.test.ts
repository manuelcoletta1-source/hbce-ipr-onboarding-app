import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  prepareIprV4CclSourceHandoff,
  type IprV4CclReadDependencies
} from "../lib/server/ipr-v4-ccl-source-adapter";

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
  emailEventHash: "1".repeat(64),
  phoneEventHash: "2".repeat(64),
  contactEventHash: "3".repeat(64),
  rotationEventHash: "4".repeat(64),
  genesisEventHash: "5".repeat(64)
};

function fixture() {
  const source =
    buildIprV4ContactSource(
      authority,
      evidence
    );

  if (!source) {
    throw new Error("SYNTHETIC_SOURCE_INVALID");
  }

  const digest =
    source.source_digest.value;

  const pathname =
    "hbce-private/ipr-v4-contact-source/" +
    digest + ".json";

  const artifact: PrivateArtifactMetadata = {
    artifactId: "artifact_v4_" + digest,
    onboardingId: authority.onboardingId,
    subjectId: authority.subjectId,
    artifactKind: "IPR_V4_CONTACT_SOURCE",
    blobReference: pathname,
    sha256: digest,
    mimeType: "application/json",
    sizeBytes: source.bytes.byteLength,
    createdAt: "2026-12-10T12:00:00.000Z"
  };

  const dependencies = {
    readEvidence: vi.fn()
      .mockResolvedValue(evidence),

    find: vi.fn()
      .mockResolvedValue(artifact),

    readBlob: vi.fn()
      .mockResolvedValue(source.bytes)
  } satisfies IprV4CclReadDependencies;

  return {
    source,
    artifact,
    dependencies
  };
}

describe("IPR V4 CCL source handoff", () => {
  it("binds the exact stored source digest", async () => {
    const f = fixture();

    const result =
      await prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      );

    expect(result.source_digest)
      .toEqual(f.source.source_digest);

    expect(result.source_artifact_id)
      .toBe(f.artifact.artifactId);

    expect(result.source_custody_checked)
      .toBe(true);

    expect(result.status)
      .toBe("SOURCE_HANDOFF_PREPARED");

    expect(f.dependencies.find)
      .toHaveBeenCalledWith(
        f.artifact.blobReference,
        authority.subjectId,
        authority.onboardingId
      );

    expect(f.dependencies.readEvidence)
      .toHaveBeenCalledTimes(2);
  });

  it("does not grant authority or issue records", async () => {
    const f = fixture();

    const result =
      await prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      );

    expect(result.decision).toBe("HOLD");

    expect(result.authority_binding_verified)
      .toBe(false);

    expect(result.issuer_configured)
      .toBe(false);

    expect(result.trusted_time_verified)
      .toBe(false);

    expect(result.ccl_record_issued)
      .toBe(false);

    expect(result.certificate_issued)
      .toBe(false);

    expect(result.runtime_access_authorized)
      .toBe(false);
  });

  it("does not expose raw source or session data", async () => {
    const f = fixture();

    const result =
      await prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      );

    const serialized = JSON.stringify(result);

    expect(serialized)
      .not.toContain(authority.sessionId);

    expect(serialized)
      .not.toContain(authority.subjectId);

    expect(serialized)
      .not.toContain(authority.onboardingId);

    expect(serialized)
      .not.toContain(evidence.emailEventHash);

    expect(result).not.toHaveProperty("bytes");
    expect(result).not.toHaveProperty("tenant_id");
    expect(result).not.toHaveProperty("ipr_ref");
    expect(result).not.toHaveProperty("mandate_ref");
    expect(result).not.toHaveProperty("signatures");
  });

  it("denies incomplete contact verification", async () => {
    const f = fixture();

    await expect(
      prepareIprV4CclSourceHandoff(
        {
          ...authority,
          issuedState: "STARTED"
        },
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");

    expect(f.dependencies.readEvidence)
      .not.toHaveBeenCalled();
  });

  it("denies missing canonical evidence", async () => {
    const f = fixture();

    f.dependencies.readEvidence
      .mockResolvedValue(null);

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  it("denies missing custody metadata", async () => {
    const f = fixture();

    f.dependencies.find
      .mockResolvedValue(null);

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  it("denies missing stored bytes", async () => {
    const f = fixture();

    f.dependencies.readBlob
      .mockResolvedValue(null);

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  const invalidMetadata = [
    { subjectId: "sub_other" },
    { onboardingId: "onb_other" },
    { artifactId: "artifact_other" },
    { blobReference: "other/source.json" },
    { sha256: "a".repeat(64) },
    { mimeType: "text/plain" },
    { sizeBytes: 1 }
  ];

  invalidMetadata.forEach((change, index) => {
    it(`denies invalid custody binding ${index}`, async () => {
      const f = fixture();

      f.dependencies.find.mockResolvedValue({
        ...f.artifact,
        ...change
      });

      await expect(
        prepareIprV4CclSourceHandoff(
          authority,
          f.dependencies
        )
      ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
    });
  });

  it("denies modified source bytes", async () => {
    const f = fixture();

    const changed = Buffer.from(
      f.source.bytes
    );

    changed[0] = 0;

    f.dependencies.readBlob
      .mockResolvedValue(changed);

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  it("denies source lost during storage access", async () => {
    const f = fixture();

    f.dependencies.readEvidence
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(null);

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  it("denies changed canonical evidence", async () => {
    const f = fixture();

    f.dependencies.readEvidence
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce({
        ...evidence,
        genesisEventHash: "6".repeat(64)
      });

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow("IPR_V4_CCL_SOURCE_HOLD");
  });

  it("sanitizes dependency failures", async () => {
    const f = fixture();

    f.dependencies.readBlob
      .mockRejectedValue(
        new Error("synthetic dependency error")
      );

    await expect(
      prepareIprV4CclSourceHandoff(
        authority,
        f.dependencies
      )
    ).rejects.toThrow(
      /^IPR_V4_CCL_SOURCE_HOLD$/
    );
  });
});
