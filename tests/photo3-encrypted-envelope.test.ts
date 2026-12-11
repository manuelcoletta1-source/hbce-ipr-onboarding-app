import {
  describe, expect, it, vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  randomBytes,
  createHash
} from "node:crypto";

import {
  sealPhoto3Evidence,
  openPhoto3Evidence,
  type Photo3EnvelopeBinding
} from "../lib/server/photo3-encrypted-envelope";

const root = randomBytes(32);
const raw = Buffer.from("synthetic-photo-evidence");

const binding: Photo3EnvelopeBinding = {
  keyId: "TEST-CUSTODY-01",
  subjectId: "TEST-SUBJECT",
  onboardingId: "TEST-ONBOARDING",
  acquisitionId: "TEST-ACQUISITION",
  artifactId: "TEST-ARTIFACT",
  pose: "FRONT",
  mimeType: "image/jpeg"
};

describe("PHOTO3 encrypted custody", () => {

  it("recovers the exact original bytes", () => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(openPhoto3Evidence(
      result.body, binding, root
    )).toEqual(raw);
  });

  it("returns encrypted evidence metadata", () => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(result.mimeType)
      .toBe("application/octet-stream");

    expect(result.body.includes(raw)).toBe(false);

    expect(result.sizeBytes)
      .toBe(result.body.length);

    expect(result.sha256).toBe(
      createHash("sha256")
        .update(result.body)
        .digest("hex")
    );
  });

  it("uses a fresh nonce", () => {
    const a = sealPhoto3Evidence(
      raw, binding, root
    );

    const b = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(a.sha256).not.toBe(b.sha256);
  });

  it.each([
    { subjectId: "OTHER" },
    { onboardingId: "OTHER" },
    { acquisitionId: "OTHER" },
    { artifactId: "OTHER" },
    { keyId: "OTHER" },
    { pose: "LEFT" as const },
    { mimeType: "image/png" }
  ])("rejects modified binding %#", change => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(() => openPhoto3Evidence(
      result.body,
      { ...binding, ...change },
      root
    )).toThrow();
  });

  it("rejects a wrong key", () => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(() => openPhoto3Evidence(
      result.body, binding, randomBytes(32)
    )).toThrow();
  });

  it("rejects modified ciphertext", () => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    const damaged = Buffer.from(result.body);
    const index = damaged.length - 1;
    const byte = damaged[index];

    if (byte === undefined) {
      throw new Error("TEST_ENVELOPE_EMPTY");
    }

    damaged[index] = byte ^ 1;

    expect(() => openPhoto3Evidence(
      damaged, binding, root
    )).toThrow();
  });

  it("rejects truncated envelopes", () => {
    const result = sealPhoto3Evidence(
      raw, binding, root
    );

    expect(() => openPhoto3Evidence(
      result.body.subarray(0, 20),
      binding,
      root
    )).toThrow();
  });

  it("rejects invalid key size", () => {
    expect(() => sealPhoto3Evidence(
      raw, binding, Buffer.alloc(16)
    )).toThrow("PHOTO3_KEY_INVALID");
  });

  it("rejects oversized evidence", () => {
    expect(() => sealPhoto3Evidence(
      Buffer.alloc(1048577),
      binding,
      root
    )).toThrow("PHOTO3_SIZE_INVALID");
  });
});
