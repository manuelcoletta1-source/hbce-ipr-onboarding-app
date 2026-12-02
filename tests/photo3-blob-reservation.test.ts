import {
  describe,
  expect,
  it,
  vi
} from "vitest";

import {
  PrivateBlobArtifactStore,
  type PrivateBlobOperations,
  type UploadPrivateArtifactInput
} from "../lib/server/private-blob-artifact-store";

const reservation = {
  artifactId:
    "artifact_00000000-0000-4000-8000-000000000001",
  blobReference:
    "hbce-private/photo-evidence/00000000-0000-4000-8000-000000000002"
};

function fixture() {
  const put =
    vi.fn<PrivateBlobOperations["put"]>();

  const get =
    vi.fn<PrivateBlobOperations["get"]>();

  const del =
    vi.fn<PrivateBlobOperations["del"]>();

  put.mockImplementation(
    async (pathname) => ({
      url: "https://private.example/blob",
      downloadUrl:
        "https://private.example/blob?download=1",
      pathname,
      etag: "test-etag",
      contentType: "image/jpeg",
      contentDisposition: "inline"
    })
  );

  const store = new PrivateBlobArtifactStore({
    put,
    get,
    del
  });

  const input: UploadPrivateArtifactInput = {
    subjectId: "LAB-SUBJECT",
    onboardingId: "LAB-ONBOARDING",
    artifactKind: "PHOTO_EVIDENCE",
    mimeType: "image/jpeg",
    body: new Uint8Array([1, 2, 3, 4]),
    reservation
  };

  return {
    store,
    input,
    put,
    get,
    del
  };
}

describe("PHOTO3 private Blob reservation", () => {
  it("preserves preallocated artifact identity", async () => {
    const { store, input, put } = fixture();

    const result = await store.upload(input);

    expect(result.artifactId)
      .toBe(reservation.artifactId);

    expect(result.blobReference)
      .toBe(reservation.blobReference);

    expect(put).toHaveBeenCalledTimes(1);

    expect(put).toHaveBeenCalledWith(
      reservation.blobReference,
      expect.any(Blob),
      {
        access: "private",
        contentType: "image/jpeg",
        addRandomSuffix: false,
        allowOverwrite: false
      }
    );
  });

  it("rejects a different returned pathname", async () => {
    const { store, input, put } = fixture();

    put.mockResolvedValueOnce({
      url: "https://private.example/other",
      downloadUrl:
        "https://private.example/other?download=1",
      pathname: "unexpected-path",
      etag: "test-etag",
      contentType: "image/jpeg",
      contentDisposition: "inline"
    });

    await expect(
      store.upload(input)
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });
  });

  it("rejects an invalid reserved artifact ID", async () => {
    const { store, input, put } = fixture();

    await expect(
      store.upload({
        ...input,
        reservation: {
          ...reservation,
          artifactId: "invalid-id"
        }
      })
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });

    expect(put).not.toHaveBeenCalled();
  });

  it("rejects an invalid reserved pathname", async () => {
    const { store, input, put } = fixture();

    await expect(
      store.upload({
        ...input,
        reservation: {
          ...reservation,
          blobReference: "invalid-path"
        }
      })
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });

    expect(put).not.toHaveBeenCalled();
  });

  it("rejects PHOTO3 reservation for other artifact kinds", async () => {
    const { store, input, put } = fixture();

    await expect(
      store.upload({
        ...input,
        artifactKind: "IDENTITY_DOCUMENT"
      })
    ).rejects.toMatchObject({
      code: "INVALID_INPUT"
    });

    expect(put).not.toHaveBeenCalled();
  });

  it("propagates upload failure without claiming custody", async () => {
    const { store, input, put, del } = fixture();

    put.mockRejectedValueOnce(
      new Error("BLOB_UPLOAD_FAILED")
    );

    await expect(
      store.upload(input)
    ).rejects.toThrow("BLOB_UPLOAD_FAILED");

    expect(del).not.toHaveBeenCalled();
  });
});
