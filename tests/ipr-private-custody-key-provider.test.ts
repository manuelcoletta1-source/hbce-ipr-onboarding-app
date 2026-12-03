import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  LocalPrivateCustodyKeyProvider,
  PRIVATE_CUSTODY_KEY_PROFILE,
  type CustodyKeyDescriptor
} from "../lib/server/ipr-private-custody-key-provider";

const binding = {
  subjectId: "subject-synthetic",
  onboardingId: "onboarding-synthetic",
  sessionId: "session-synthetic",
  requestId: "request-synthetic",
  recordId: "record-synthetic",
  keyId: "synthetic-key-v1"
};

const descriptor: CustodyKeyDescriptor = {
  profile: PRIVATE_CUSTODY_KEY_PROFILE,
  algorithm: "AES-256-GCM",
  purpose: "IPR_PRIVATE_IDENTITY_CUSTODY",
  environment: "LOCAL_TEST",
  keyId: binding.keyId,
  subjectId: binding.subjectId,
  onboardingId: binding.onboardingId,
  state: "ACTIVE",
  validFrom: "2026-12-01T00:00:00.000Z",
  validUntil: "2026-12-31T00:00:00.000Z"
};

function harness() {
  const original = randomBytes(32);
  const material = Buffer.from(original);

  const getDescriptor = vi.fn(
    async (): Promise<CustodyKeyDescriptor | null> =>
      descriptor
  );

  const loadKey = vi.fn(
    async (): Promise<Buffer | null> => material
  );

  const clock = vi.fn(
    () => new Date("2026-12-03T12:00:00.000Z")
  );

  const provider = new LocalPrivateCustodyKeyProvider(
    { getDescriptor },
    { loadKey },
    clock
  );

  return {
    provider,
    original,
    material,
    getDescriptor,
    loadKey,
    clock
  };
}

describe("Local private custody key lifecycle", () => {
  it("returns an independent authorized key copy", async () => {
    const h = harness();

    const key = await h.provider.resolveForCustody(binding);

    expect(key).toEqual(h.original);
    expect(key).not.toBe(h.material);
    expect(h.material).toEqual(Buffer.alloc(32));
    expect(h.getDescriptor).toHaveBeenCalledTimes(2);
    expect(h.loadKey).toHaveBeenCalledTimes(1);

    key?.fill(0);
  });

  it.each([
    "SUSPENDED",
    "REVOKED",
    "RETIRED"
  ] as const)("denies key state %s", async (state) => {
    const h = harness();

    h.getDescriptor.mockResolvedValue({
      ...descriptor,
      state
    });

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it.each([
    { subjectId: "foreign-subject" },
    { onboardingId: "foreign-onboarding" },
    { keyId: "foreign-key" },
    { environment: "PRODUCTION" },
    { purpose: "FOREIGN_PURPOSE" },
    { algorithm: "UNKNOWN" },
    { profile: "UNKNOWN" },
    { validFrom: "2027-01-01T00:00:00.000Z" },
    { validUntil: "2026-12-03T12:00:00.000Z" },
    { validUntil: "invalid" },
    { validFrom: "2026-12-01" }
  ])("denies invalid descriptor %j", async (patch) => {
    const h = harness();

    h.getDescriptor.mockResolvedValue({
      ...descriptor,
      ...patch
    } as CustodyKeyDescriptor);

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it("denies missing registry records", async () => {
    const h = harness();

    h.getDescriptor.mockResolvedValue(null);

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it("denies registry failure", async () => {
    const h = harness();

    h.getDescriptor.mockRejectedValue(
      new Error("SYNTHETIC_REGISTRY_FAILURE")
    );

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it("denies material source failure", async () => {
    const h = harness();

    h.loadKey.mockRejectedValue(
      new Error("SYNTHETIC_MATERIAL_FAILURE")
    );

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();
  });

  it("denies unavailable material", async () => {
    const h = harness();

    h.loadKey.mockResolvedValue(null);

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();
  });

  it.each([0, 16, 31, 33, 64])(
    "denies and clears invalid key length %s",
    async (length) => {
      const h = harness();
      const invalid = randomBytes(length);

      h.loadKey.mockResolvedValue(invalid);

      expect(await h.provider.resolveForCustody(binding))
        .toBeNull();

      expect(invalid).toEqual(Buffer.alloc(length));
    }
  );

  it("denies revocation during key retrieval", async () => {
    const h = harness();

    h.getDescriptor
      .mockResolvedValueOnce(descriptor)
      .mockResolvedValueOnce({
        ...descriptor,
        state: "REVOKED"
      });

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.material).toEqual(Buffer.alloc(32));
  });

  it("denies expiration during key retrieval", async () => {
    const h = harness();

    h.clock
      .mockReturnValueOnce(
        new Date("2026-12-03T12:00:00.000Z")
      )
      .mockReturnValueOnce(
        new Date("2026-12-31T00:00:00.000Z")
      );

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.material).toEqual(Buffer.alloc(32));
  });

  it("denies changed key validity metadata", async () => {
    const h = harness();

    h.getDescriptor
      .mockResolvedValueOnce(descriptor)
      .mockResolvedValueOnce({
        ...descriptor,
        validUntil: "2027-01-01T00:00:00.000Z"
      });

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.material).toEqual(Buffer.alloc(32));
  });

  it("denies failed second registry verification", async () => {
    const h = harness();

    h.getDescriptor
      .mockResolvedValueOnce(descriptor)
      .mockRejectedValueOnce(
        new Error("SYNTHETIC_RECHECK_FAILURE")
      );

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.material).toEqual(Buffer.alloc(32));
  });

  it("denies malformed request binding", async () => {
    const h = harness();

    expect(await h.provider.resolveForCustody({
      ...binding,
      requestId: "invalid\nrequest"
    })).toBeNull();

    expect(h.getDescriptor).not.toHaveBeenCalled();
    expect(h.loadKey).not.toHaveBeenCalled();
  });

  it("denies invalid server clock", async () => {
    const h = harness();

    h.clock.mockReturnValue(new Date(NaN));

    expect(await h.provider.resolveForCustody(binding))
      .toBeNull();

    expect(h.loadKey).not.toHaveBeenCalled();
  });
});
