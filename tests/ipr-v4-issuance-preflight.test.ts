import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  prepareIprV4IssuancePreflight,
  type IprV4IssuancePreflightDependencies
} from "../lib/server/ipr-v4-issuance-preflight";

import {
  ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
  type OnboardingCanonicalSubjectState
} from "../lib/onboarding-canonical-subject-state";

import {
  buildIprV4ContactSource
} from "../lib/server/ipr-v4-contact-source";

import type {
  PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

const authority = {
  subjectId: "sub_preflight_synthetic",
  onboardingId: "onb_preflight_synthetic",
  sessionId: "session_preflight_synthetic",
  issuedState: "CONTACT_VERIFIED" as const
};

const evidence = {
  emailEventHash: "1".repeat(64),
  phoneEventHash: "2".repeat(64),
  contactEventHash: "3".repeat(64),
  rotationEventHash: "4".repeat(64),
  genesisEventHash: "5".repeat(64)
};

function laboratory() {
  const state: OnboardingCanonicalSubjectState = {
    version: ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,

    ipr: null,
    iprCard: null,
    operationalCertificate: null,
    latestPhase: null,

    revocationState: "clear",
    revision: 1,

    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  };

  const source = buildIprV4ContactSource(
    authority,
    evidence
  );

  if (!source) {
    throw new Error("LAB_SOURCE_UNAVAILABLE");
  }

  const digest = source.source_digest.value;

  const artifact: PrivateArtifactMetadata = {
    artifactId: "artifact_v4_" + digest,
    onboardingId: authority.onboardingId,
    subjectId: authority.subjectId,
    artifactKind: "IPR_V4_CONTACT_SOURCE",

    blobReference:
      "hbce-private/ipr-v4-contact-source/" +
      digest + ".json",

    sha256: digest,
    mimeType: "application/json",
    sizeBytes: source.bytes.byteLength,
    createdAt: "2026-01-01T00:00:00.000Z"
  };

  const dependencies = {
    canonical: {
      getByOnboardingId:
        vi.fn().mockResolvedValue(state)
    },

    custody: {
      readEvidence:
        vi.fn().mockResolvedValue(evidence),

      find:
        vi.fn().mockResolvedValue(artifact),

      readBlob:
        vi.fn().mockResolvedValue(source.bytes)
    }
  } satisfies IprV4IssuancePreflightDependencies;

  return {
    state,
    source,
    dependencies
  };
}

describe("IPR V4 canonical issuance preflight", () => {
  it("binds the source to a stable canonical revision", async () => {
    const lab = laboratory();

    const result =
      await prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      );

    expect(result.status)
      .toBe("SOURCE_REVIEW_READY");

    expect(result.canonical_revision).toBe(1);

    expect(result.source_digest)
      .toEqual(lab.source.source_digest);

    expect(result.subject_binding_checked).toBe(true);
    expect(result.source_custody_checked).toBe(true);

    expect(
      lab.dependencies.canonical.getByOnboardingId
    ).toHaveBeenCalledTimes(2);
  });

  it("does not grant authority or issue credentials", async () => {
    const lab = laboratory();

    const result =
      await prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      );

    expect(result.decision).toBe("HOLD");

    expect(result).toMatchObject({
      release_contract_reconciled: false,
      tenant_authority_verified: false,
      identity_verified: false,
      operator_approval_verified: false,
      mandate_verified: false,
      issuer_qualified: false,
      trusted_time_verified: false,
      issuance_authorized: false,
      ccl_record_issued: false,
      certificate_issued: false,
      runtime_access_authorized: false
    });
  });

  it("does not expose raw subject or session data", async () => {
    const lab = laboratory();

    const result =
      await prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      );

    const raw = JSON.stringify(result);

    expect(raw).not.toContain(authority.subjectId);
    expect(raw).not.toContain(authority.onboardingId);
    expect(raw).not.toContain(authority.sessionId);
    expect(raw).not.toContain(evidence.emailEventHash);

    expect(result).not.toHaveProperty("bytes");
    expect(result).not.toHaveProperty("signatures");
  });

  it("denies missing canonical state", async () => {
    const lab = laboratory();

    lab.dependencies.canonical
      .getByOnboardingId.mockResolvedValue(null);

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");

    expect(lab.dependencies.custody.readEvidence)
      .not.toHaveBeenCalled();
  });

  for (const change of [
    {subjectId: "other_subject"},
    {onboardingId: "other_onboarding"},
    {revision: -1},
    {revocationState: "revoked"},
    {revocationState: "suspended"},
    {revocationState: "expired"},
    {revocationState: "under_review"},
    {revocationState: null}
  ]) {
    it(`denies invalid canonical state ${JSON.stringify(change)}`, async () => {
      const lab = laboratory();

      lab.dependencies.canonical
        .getByOnboardingId.mockResolvedValue({
          ...lab.state,
          ...change
        });

      await expect(
        prepareIprV4IssuancePreflight(
          authority,
          lab.dependencies
        )
      ).rejects.toThrow(
        "IPR_V4_ISSUANCE_PREFLIGHT_HOLD"
      );
    });
  }

  it("denies a competing legacy identity", async () => {
    const lab = laboratory();

    lab.dependencies.canonical
      .getByOnboardingId.mockResolvedValue({
        ...lab.state,
        ipr: {
          iprId: "existing_synthetic_ipr"
        }
      });

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");
  });

  it("denies incomplete session authority", async () => {
    const lab = laboratory();

    await expect(
      prepareIprV4IssuancePreflight(
        {
          ...authority,
          issuedState: "STARTED"
        },
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");

    expect(
      lab.dependencies.canonical.getByOnboardingId
    ).not.toHaveBeenCalled();
  });

  it("denies canonical revision changes", async () => {
    const lab = laboratory();

    lab.dependencies.canonical
      .getByOnboardingId
      .mockResolvedValueOnce(lab.state)
      .mockResolvedValueOnce({
        ...lab.state,
        revision: 2
      });

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");
  });

  it("denies revocation during custody verification", async () => {
    const lab = laboratory();

    lab.dependencies.canonical
      .getByOnboardingId
      .mockResolvedValueOnce(lab.state)
      .mockResolvedValueOnce({
        ...lab.state,
        revocationState: "revoked"
      });

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");
  });

  it("denies missing custody", async () => {
    const lab = laboratory();

    lab.dependencies.custody.find
      .mockResolvedValue(null);

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow("IPR_V4_ISSUANCE_PREFLIGHT_HOLD");
  });

  it("sanitizes repository failures", async () => {
    const lab = laboratory();

    lab.dependencies.canonical
      .getByOnboardingId.mockRejectedValue(
        new Error("synthetic repository failure")
      );

    await expect(
      prepareIprV4IssuancePreflight(
        authority,
        lab.dependencies
      )
    ).rejects.toThrow(
      /^IPR_V4_ISSUANCE_PREFLIGHT_HOLD$/
    );
  });
});
