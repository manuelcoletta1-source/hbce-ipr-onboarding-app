import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  PrivateBlobArtifactStore,
  type PrivateBlobOperations,
  type PrivateArtifactKind,
  type PrivateBlobPut
} from "../lib/server/private-blob-artifact-store";

const uuid =
  "12345678-1234-4234-8234-123456789abc";

function setup() {
  const put = vi.fn<PrivateBlobPut>(
    async (pathname) => ({
      pathname
    } as Awaited<ReturnType<PrivateBlobPut>>)
  );

  const operations: PrivateBlobOperations = {
    put,
    get: async () => null,
    del: async () => {}
  };

  return {
    put,
    store: new PrivateBlobArtifactStore(operations)
  };
}

function input(
  artifactKind: PrivateArtifactKind,
  folder: string
) {
  return {
    reservation: {
      artifactId: `artifact_${uuid}`,
      blobReference: `hbce-private/${folder}/${uuid}`
    },
    subjectId: "subject-test",
    onboardingId: "onboarding-test",
    artifactKind,
    mimeType: "application/octet-stream",
    body: new Uint8Array([1, 2, 3])
  };
}

describe("HBCE document upload reservations", () => {
  it.each([
    ["FISCAL_DOCUMENT", "fiscal-document"],
    ["IDENTITY_DOCUMENT", "identity-document"],
    ["PHOTO_EVIDENCE", "photo-evidence"]
  ] as const)(
    "supports reserved private upload for %s",
    async (kind, folder) => {
      const { store, put } = setup();
      const request = input(kind, folder);

      const result = await store.upload(request);

      expect(result.artifactKind).toBe(kind);
      expect(result.artifactId)
        .toBe(request.reservation.artifactId);
      expect(result.blobReference)
        .toBe(request.reservation.blobReference);
      expect(result.subjectId).toBe("subject-test");
      expect(result.onboardingId)
        .toBe("onboarding-test");
      expect(result.sha256)
        .toMatch(/^[a-f0-9]{64}$/);

      expect(put).toHaveBeenCalledWith(
        request.reservation.blobReference,
        expect.any(Blob),
        {
          access: "private",
          contentType: "application/octet-stream",
          addRandomSuffix: false,
          allowOverwrite: false
        }
      );
    }
  );

  it.each([
    ["FISCAL_DOCUMENT", "identity-document"],
    ["IDENTITY_DOCUMENT", "photo-evidence"],
    ["PHOTO_EVIDENCE", "fiscal-document"],
    ["VIDEO_LIVENESS_EVIDENCE", "video-liveness-evidence"],
    ["OPERATIONAL_CERTIFICATE", "operational-certificate"]
  ] as const)(
    "rejects invalid reservation for %s",
    async (kind, folder) => {
      const { store, put } = setup();

      await expect(
        store.upload(input(kind, folder))
      ).rejects.toMatchObject({
        code: "INVALID_INPUT"
      });

      expect(put).not.toHaveBeenCalled();
    }
  );

  it("rejects malformed artifact identifiers", async () => {
    const { store, put } = setup();

    const request = input(
      "FISCAL_DOCUMENT",
      "fiscal-document"
    );

    request.reservation.artifactId = "invalid";

    await expect(
      store.upload(request)
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });

    expect(put).not.toHaveBeenCalled();
  });

  it("rejects malformed reserved pathnames", async () => {
    const { store, put } = setup();

    const request = input(
      "IDENTITY_DOCUMENT",
      "identity-document"
    );

    request.reservation.blobReference =
      "hbce-private/identity-document/invalid";

    await expect(
      store.upload(request)
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });

    expect(put).not.toHaveBeenCalled();
  });
});
