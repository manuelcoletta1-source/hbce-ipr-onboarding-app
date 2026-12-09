import { describe, expect, it, vi } from "vitest";

import {
  readIprV4IntakeReadiness
} from "../lib/server/ipr-v4-intake-readiness";

import {
  isIprV4IntakeAvailable
} from "../lib/ipr-v4-contact-intake";

const authority = {
  sessionId: "session_synthetic",
  onboardingId: "onb_synthetic",
  subjectId: "sub_synthetic",
  issuedState: "STARTED" as const
};

const payload = {
  ok: true,
  profile: "HBCE-IPR-EU-MIN-V4-CANDIDATE",
  intake_available: true,
  certificate_issued: false,
  runtime_access_authorized: false,
  decision: "HOLD"
};

describe("IPR V4 server intake readiness", () => {
  it("uses a canonical subject and session binding", async () => {
    const query = vi.fn().mockResolvedValue([
      { intake_available: true }
    ]);

    await expect(
      readIprV4IntakeReadiness(authority, query)
    ).resolves.toBe(true);

    const call = query.mock.calls[0];

    expect(call?.[0])
      .toContain("s.session_id = $1");

    expect(call?.[0])
      .toContain("s.onboarding_id = $2");

    expect(call?.[0])
      .toContain("s.subject_id = $3");

    expect(call?.[0])
      .toContain("o.revocation_state = 'clear'");

    expect(call?.[0])
      .toContain("SESSION_ROTATED");

    expect(call?.[1]).toEqual([
      authority.sessionId,
      authority.onboardingId,
      authority.subjectId
    ]);
  });

  it("rejects a completed contact session", async () => {
    const query = vi.fn();

    await expect(
      readIprV4IntakeReadiness(
        {
          ...authority,
          issuedState: "CONTACT_VERIFIED"
        },
        query
      )
    ).resolves.toBe(false);

    expect(query).not.toHaveBeenCalled();
  });

  const invalidRows = [
    [],
    [{ intake_available: false }],
    [{ intake_available: "true" }],
    [{ intake_available: null }],
    [
      { intake_available: true },
      { intake_available: true }
    ]
  ];

  invalidRows.forEach((rows, index) => {
    it(`denies invalid SQL result ${index}`, async () => {
      const query = vi.fn().mockResolvedValue(rows);

      await expect(
        readIprV4IntakeReadiness(
          authority,
          query
        )
      ).resolves.toBe(false);
    });
  });

  it("does not simulate readiness on dependency failure", async () => {
    const query = vi.fn().mockRejectedValue(
      new Error("synthetic outage")
    );

    await expect(
      readIprV4IntakeReadiness(authority, query)
    ).rejects.toThrow("synthetic outage");
  });
});

describe("IPR V4 intake display boundary", () => {
  it("accepts only the exact candidate response", () => {
    expect(
      isIprV4IntakeAvailable(200, payload)
    ).toBe(true);
  });

  it.each([401, 403, 404, 500, 503])(
    "does not open intake for HTTP %s",
    status => {
      expect(
        isIprV4IntakeAvailable(status, payload)
      ).toBe(false);
    }
  );

  const invalid = [
    null,
    {},
    { ...payload, ok: false },
    { ...payload, intake_available: false },
    { ...payload, certificate_issued: true },
    { ...payload, runtime_access_authorized: true },
    { ...payload, decision: "ALLOW" },
    { ...payload, profile: "UNKNOWN" },
    { ...payload, subject_id: "synthetic" }
  ];

  invalid.forEach((value, index) => {
    it(`rejects invalid response ${index}`, () => {
      expect(
        isIprV4IntakeAvailable(200, value)
      ).toBe(false);
    });
  });
});
