import {
  describe,
  expect,
  it,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  NeonIprPrivateCustodyKeyRegistry
} from "../lib/server/neon-ipr-private-custody-key-registry";

import type {
  OnboardingSessionDatabaseExecutor
} from "../lib/server/neon-onboarding-session-repository";

const fixture = {
  key_id: "key-synthetic",
  subject_id: "subject-synthetic",
  onboarding_id: "onboarding-synthetic",
  profile: "HBCE-IPR-CUSTODY-KEY-1.0",
  algorithm: "AES-256-GCM",
  purpose: "IPR_PRIVATE_IDENTITY_CUSTODY",
  environment: "LOCAL_TEST",
  key_state: "ACTIVE",
  valid_from: "2026-12-01T00:00:00.000Z",
  valid_until: "2027-01-01T00:00:00.000Z"
};

function harness() {
  const query =
    vi.fn<OnboardingSessionDatabaseExecutor["query"]>();

  query.mockResolvedValue([{ ...fixture }]);

  return {
    query,
    registry:
      new NeonIprPrivateCustodyKeyRegistry({ query })
  };
}

describe("Persistent IPR custody key registry", () => {
  it("returns an immutable scoped descriptor", async () => {
    const h = harness();

    const result = await h.registry.getDescriptor(
      fixture.key_id
    );

    expect(result).toEqual({
      profile: fixture.profile,
      algorithm: fixture.algorithm,
      purpose: fixture.purpose,
      environment: fixture.environment,
      keyId: fixture.key_id,
      subjectId: fixture.subject_id,
      onboardingId: fixture.onboarding_id,
      state: fixture.key_state,
      validFrom: fixture.valid_from,
      validUntil: fixture.valid_until
    });

    expect(Object.isFrozen(result)).toBe(true);
    expect(h.query).toHaveBeenCalledTimes(1);

    const call = h.query.mock.calls[0];

    if (!call) {
      throw new Error("EXPECTED_REGISTRY_QUERY_MISSING");
    }

    const [sql, parameters] = call;

    expect(parameters).toEqual([fixture.key_id]);
    expect(sql).toContain("WHERE k.key_id = $1");
    expect(sql).toContain("e.revision = k.revision");
    expect(sql).toContain(
      "e.resulting_state = k.key_state"
    );
    expect(sql).not.toContain("material_reference");
    expect(sql).not.toContain("SELECT *");
  });

  it.each([
    "ACTIVE",
    "SUSPENDED",
    "REVOKED",
    "RETIRED"
  ])("preserves lifecycle state %s", async state => {
    const h = harness();

    h.query.mockResolvedValue([
      { ...fixture, key_state: state }
    ]);

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toMatchObject({ state });
  });

  it.each([
    "",
    "key with spaces",
    "key\n",
    "a".repeat(161)
  ])("rejects malformed identifiers", async keyId => {
    const h = harness();

    expect(
      await h.registry.getDescriptor(keyId)
    ).toBeNull();

    expect(h.query).not.toHaveBeenCalled();
  });

  it.each([
    { key_id: "foreign-key" },
    { subject_id: "" },
    { onboarding_id: null },
    { profile: "UNKNOWN" },
    { algorithm: "UNKNOWN" },
    { purpose: "UNKNOWN" },
    { environment: "PRODUCTION" },
    { key_state: "UNKNOWN" },
    { valid_from: "infinity" },
    { valid_until: "invalid" },
    { valid_from: fixture.valid_until },
    { valid_until: fixture.valid_from }
  ])("rejects invalid descriptor %j", async patch => {
    const h = harness();

    h.query.mockResolvedValue([
      { ...fixture, ...patch }
    ]);

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toBeNull();
  });

  it("denies missing descriptor", async () => {
    const h = harness();
    h.query.mockResolvedValue([]);

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toBeNull();
  });

  it("denies ambiguous descriptors", async () => {
    const h = harness();

    h.query.mockResolvedValue([
      { ...fixture },
      { ...fixture }
    ]);

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toBeNull();
  });

  it("fails closed on database dependency error", async () => {
    const h = harness();

    h.query.mockRejectedValue(
      new Error("SYNTHETIC_DATABASE_FAILURE")
    );

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toBeNull();

    expect(h.query).toHaveBeenCalledTimes(1);
  });

  it("does not cache lifecycle state", async () => {
    const h = harness();

    h.query
      .mockResolvedValueOnce([{ ...fixture }])
      .mockResolvedValueOnce([
        { ...fixture, key_state: "REVOKED" }
      ]);

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toMatchObject({ state: "ACTIVE" });

    expect(
      await h.registry.getDescriptor(fixture.key_id)
    ).toMatchObject({ state: "REVOKED" });

    expect(h.query).toHaveBeenCalledTimes(2);
  });
});
