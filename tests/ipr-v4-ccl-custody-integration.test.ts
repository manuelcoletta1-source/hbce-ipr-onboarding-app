import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  ensureIprV4ContactCustody,
  type IprV4CustodyDependencies
} from "../lib/server/ipr-v4-contact-custody-service";

import {
  prepareIprV4CclSourceHandoff
} from "../lib/server/ipr-v4-ccl-source-adapter";

import type {
  PrivateArtifactMetadata
} from "../lib/server/private-blob-artifact-store";

const authority = {
  sessionId: "session_integration",
  onboardingId: "onb_integration",
  subjectId: "sub_integration",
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
  const metadata =
    new Map<string, PrivateArtifactMetadata>();

  const blobs =
    new Map<string, Uint8Array>();

  let active = true;

  const dependencies = {
    readEvidence: vi.fn().mockImplementation(
      async () => active ? evidence : null
    ),

    find: vi.fn().mockImplementation(
      async (
        pathname: string,
        subjectId: string,
        onboardingId: string
      ) => {
        const value = metadata.get(pathname);

        if (
          !value ||
          value.subjectId !== subjectId ||
          value.onboardingId !== onboardingId
        ) {
          return null;
        }

        return {...value};
      }
    ),

    insert: vi.fn().mockImplementation(
      async (value: PrivateArtifactMetadata) => {
        const path = value.blobReference;

        if (metadata.has(path)) {
          throw new Error(
            "SYNTHETIC_DUPLICATE_METADATA"
          );
        }

        metadata.set(path, {...value});

        return {...value};
      }
    ),

    readBlob: vi.fn().mockImplementation(
      async (pathname: string) => {
        const value = blobs.get(pathname);

        return value
          ? Uint8Array.from(value)
          : null;
      }
    ),

    createBlob: vi.fn().mockImplementation(
      async (
        pathname: string,
        bytes: Uint8Array
      ) => {
        if (blobs.has(pathname)) {
          throw new Error(
            "SYNTHETIC_DUPLICATE_BLOB"
          );
        }

        blobs.set(
          pathname,
          Uint8Array.from(bytes)
        );
      }
    )
  } satisfies IprV4CustodyDependencies;

  return {
    dependencies,
    metadata,
    blobs,
    revoke() {
      active = false;
    }
  };
}

describe(
  "IPR V4 custody to CCL handoff integration",
  () => {

    it("blocks handoff before custody", async () => {
      const lab = laboratory();

      await expect(
        prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        )
      ).rejects.toThrow(
        "IPR_V4_CCL_SOURCE_HOLD"
      );

      expect(lab.metadata.size).toBe(0);
      expect(lab.blobs.size).toBe(0);
    });

    it("hands off the exact source created by custody", async () => {
      const lab = laboratory();

      const custody =
        await ensureIprV4ContactCustody(
          authority,
          lab.dependencies
        );

      const handoff =
        await prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        );

      expect(handoff.source_digest)
        .toEqual(custody.source_digest);

      expect(handoff.source_artifact_id)
        .toBe(custody.artifact.artifactId);

      expect(handoff.source_custody_checked)
        .toBe(true);

      expect(lab.metadata.size).toBe(1);
      expect(lab.blobs.size).toBe(1);

      expect(handoff.decision).toBe("HOLD");
      expect(handoff.ccl_record_issued).toBe(false);
      expect(handoff.certificate_issued).toBe(false);

      expect(handoff.runtime_access_authorized)
        .toBe(false);
    });

    it("preserves custody during repeated handoffs", async () => {
      const lab = laboratory();

      await ensureIprV4ContactCustody(
        authority,
        lab.dependencies
      );

      const first =
        await prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        );

      const second =
        await prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        );

      expect(second).toEqual(first);

      expect(lab.dependencies.createBlob)
        .toHaveBeenCalledTimes(1);

      expect(lab.dependencies.insert)
        .toHaveBeenCalledTimes(1);

      expect(lab.metadata.size).toBe(1);
      expect(lab.blobs.size).toBe(1);
    });

    it("denies handoff after loss of valid evidence", async () => {
      const lab = laboratory();

      await ensureIprV4ContactCustody(
        authority,
        lab.dependencies
      );

      lab.revoke();

      await expect(
        prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        )
      ).rejects.toThrow(
        "IPR_V4_CCL_SOURCE_HOLD"
      );

      expect(lab.metadata.size).toBe(1);
      expect(lab.blobs.size).toBe(1);
    });

    it("denies altered stored bytes", async () => {
      const lab = laboratory();

      const custody =
        await ensureIprV4ContactCustody(
          authority,
          lab.dependencies
        );

      const pathname =
        custody.artifact.blobReference;

      const stored = lab.blobs.get(pathname);

      if (!stored) {
        throw new Error("LAB_FIXTURE_MISSING");
      }

      const changed = Uint8Array.from(stored);

      changed[0] = changed[0]! ^ 1;

      lab.blobs.set(pathname, changed);

      await expect(
        prepareIprV4CclSourceHandoff(
          authority,
          lab.dependencies
        )
      ).rejects.toThrow(
        "IPR_V4_CCL_SOURCE_HOLD"
      );

      expect(lab.dependencies.createBlob)
        .toHaveBeenCalledTimes(1);
    });

    it("does not reuse another subject's custody", async () => {
      const lab = laboratory();

      await ensureIprV4ContactCustody(
        authority,
        lab.dependencies
      );

      await expect(
        prepareIprV4CclSourceHandoff(
          {
            ...authority,
            subjectId: "sub_other"
          },
          lab.dependencies
        )
      ).rejects.toThrow(
        "IPR_V4_CCL_SOURCE_HOLD"
      );
    });
  }
);
