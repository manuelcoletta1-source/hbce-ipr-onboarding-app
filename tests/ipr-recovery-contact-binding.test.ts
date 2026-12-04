import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  afterEach
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  sealVerifiedContact
} from "../lib/server/ipr-contact-crypto";

import {
  deriveRecoveryContactDigest
} from "../lib/server/ipr-recovery-contact-binding";

const binding = {
  subjectId: "sub_SYNTHETIC",
  onboardingId: "onb_SYNTHETIC",
  lookupKeyId: "TEST-LOOKUP"
};

beforeEach(() => {
  vi.stubEnv(
    "HBCE_CONTACT_LOOKUP_KEY",
    "a".repeat(64)
  );
  vi.stubEnv(
    "HBCE_CONTACT_CUSTODY_KEY",
    "b".repeat(64)
  );
  vi.stubEnv(
    "HBCE_CONTACT_LOOKUP_KEY_ID",
    "TEST-LOOKUP"
  );
  vi.stubEnv(
    "HBCE_CONTACT_CUSTODY_KEY_ID",
    "TEST-CUSTODY"
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Recovery Contact Binding", () => {

  for (const [channel, contact] of [
    ["EMAIL", "synthetic@example.test"],
    ["PHONE", "+12025550123"]
  ] as const) {

    it(
      "matches persistent registry: " + channel,
      () => {
        const sealed = sealVerifiedContact(
          contact,
          {
            contactRecordId: "contact_TEST",
            subjectId: binding.subjectId,
            onboardingId: binding.onboardingId,
            sessionId: "session_TEST",
            eventId: "evt_TEST",
            channel,
            verificationEvidenceSha256:
              "c".repeat(64),
            verifiedAt:
              "2026-12-04T16:00:00.000Z"
          }
        );

        expect(
          deriveRecoveryContactDigest(
            contact, channel, binding
          )
        ).toBe(sealed.lookupDigest);
      }
    );
  }

  it("isolates individual subjects", () => {
    const contact = "synthetic@example.test";

    expect(
      deriveRecoveryContactDigest(
        contact, "EMAIL", binding
      )
    ).not.toBe(
      deriveRecoveryContactDigest(
        contact,
        "EMAIL",
        {
          ...binding,
          subjectId: "sub_OTHER"
        }
      )
    );
  });

  it("isolates onboarding positions", () => {
    const contact = "synthetic@example.test";

    expect(
      deriveRecoveryContactDigest(
        contact, "EMAIL", binding
      )
    ).not.toBe(
      deriveRecoveryContactDigest(
        contact,
        "EMAIL",
        {
          ...binding,
          onboardingId: "onb_OTHER"
        }
      )
    );
  });

  it("rejects foreign lookup key identifier", () => {
    expect(() =>
      deriveRecoveryContactDigest(
        "synthetic@example.test",
        "EMAIL",
        {
          ...binding,
          lookupKeyId: "FOREIGN-KEY"
        }
      )
    ).toThrow("RECOVERY_LOOKUP_KEY_UNAVAILABLE");
  });

  it("rejects invalid phone", () => {
    expect(() =>
      deriveRecoveryContactDigest(
        "123", "PHONE", binding
      )
    ).toThrow("RECOVERY_PHONE_INVALID");
  });

  it("rejects unavailable lookup key", () => {
    vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY", "");

    expect(() =>
      deriveRecoveryContactDigest(
        "synthetic@example.test",
        "EMAIL",
        binding
      )
    ).toThrow("RECOVERY_LOOKUP_KEY_UNAVAILABLE");
  });
});
