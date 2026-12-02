import { describe, expect, it } from "vitest";

import {
  readPhoto3Form
} from "../lib/server/photo3-http-body";

import {
  PHOTO3_MAX_REQUEST_BYTES
} from "../lib/server/photo3-multipart";

const url = "https://example.test/photo3";

describe("PHOTO3 HTTP body boundary", () => {
  it("parses valid multipart data", async () => {
    const form = new FormData();
    form.set("consent", "true");

    const request = new Request(url, {
      method: "POST",
      body: form
    });

    const result = await readPhoto3Form(request);

    expect(result.get("consent")).toBe("true");
  });

  it("rejects JSON requests", async () => {
    const request = new Request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: "{}"
    });

    await expect(
      readPhoto3Form(request)
    ).rejects.toThrow(
      "PHOTO3_CONTENT_TYPE_INVALID"
    );
  });

  it("rejects excessive declared length", async () => {
    const request = new Request(url, {
      method: "POST",
      headers: {
        "content-type":
          "multipart/form-data; boundary=test",
        "content-length":
          String(PHOTO3_MAX_REQUEST_BYTES + 1)
      },
      body: "test"
    });

    await expect(
      readPhoto3Form(request)
    ).rejects.toThrow(
      "PHOTO3_REQUEST_TOO_LARGE"
    );
  });

  it("rejects excessive actual bytes", async () => {
    const request = new Request(url, {
      method: "POST",
      headers: {
        "content-type":
          "multipart/form-data; boundary=test"
      },
      body: new Uint8Array(
        PHOTO3_MAX_REQUEST_BYTES + 1
      )
    });

    await expect(
      readPhoto3Form(request)
    ).rejects.toThrow(
      "PHOTO3_REQUEST_TOO_LARGE"
    );
  });

  it("rejects misleading content length", async () => {
    const request = new Request(url, {
      method: "POST",
      headers: {
        "content-type":
          "multipart/form-data; boundary=test",
        "content-length": "1"
      },
      body: "test"
    });

    await expect(
      readPhoto3Form(request)
    ).rejects.toThrow(
      "PHOTO3_LENGTH_MISMATCH"
    );
  });

  it("rejects malformed multipart", async () => {
    const request = new Request(url, {
      method: "POST",
      headers: {
        "content-type":
          "multipart/form-data; boundary=test"
      },
      body: "invalid multipart"
    });

    await expect(
      readPhoto3Form(request)
    ).rejects.toThrow(
      "PHOTO3_MULTIPART_INVALID"
    );
  });
});
