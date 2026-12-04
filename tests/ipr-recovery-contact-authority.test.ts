import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach
} from "vitest";

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  derive: vi.fn()
}));

vi.mock("@neondatabase/serverless", () => ({
  neon: () => mocks.sql
}));

vi.mock(
  "../lib/server/ipr-recovery-contact-binding",
  () => ({
    deriveRecoveryContactDigest: mocks.derive
  })
);

import {
  assertRecoveryContactAuthority
} from "../lib/server/ipr-recovery-contact-authority";

import type {
  OnboardingSessionAuthority
} from "../lib/server/onboarding-session-authority";

const url =
  "postgresql://synthetic:synthetic@" +
  "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech/lab";

const authority = {
  sessionId: "session_SYNTHETIC",
  subjectId: "subject_SYNTHETIC",
  onboardingId: "onboarding_SYNTHETIC",
  issuedState: "STARTED"
} as OnboardingSessionAuthority;

const emailDigest = "a".repeat(64);
const phoneDigest = "b".repeat(64);

const validRow = {
  subject_id: authority.subjectId,
  onboarding_id: authority.onboardingId,
  lookup_key_id: "SYNTHETIC-LOOKUP",
  expected_email_digest: emailDigest,
  expected_phone_digest: phoneDigest,
  authority_valid: true
};

beforeEach(() => {
  vi.resetAllMocks();

  vi.stubEnv("HBCE_GATE01_PREVIEW", "1");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("DATABASE_URL", url);
  vi.stubEnv("HBCE_GATE01_LAB_DATABASE_URL", url);

  mocks.sql.mockResolvedValue([validRow]);
  mocks.derive.mockReturnValue(emailDigest);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Recovery Contact Authority", () => {

  it("preserves ordinary non-preview behavior", async () => {
    vi.stubEnv("HBCE_GATE01_PREVIEW", "0");

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).resolves.toBeUndefined();

    expect(mocks.sql).not.toHaveBeenCalled();
  });

  it("does not execute recovery checks in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    await assertRecoveryContactAuthority(
      authority,
      "EMAIL",
      "synthetic@example.test"
    );

    expect(mocks.sql).not.toHaveBeenCalled();
  });

  it("denies mismatched database binding", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://invalid");

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_DATABASE_BINDING_INVALID"
    );
  });

  it("denies non-STARTED session", async () => {
    await expect(
      assertRecoveryContactAuthority(
        {
          ...authority,
          issuedState: "CONTACT_VERIFIED"
        },
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_SESSION_STATE_INVALID"
    );
  });

  it("preserves ordinary sessions without recovery records", async () => {
    mocks.sql.mockResolvedValue([]);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).resolves.toBeUndefined();

    expect(mocks.derive).not.toHaveBeenCalled();
  });

  it("accepts authorized email digest", async () => {
    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).resolves.toBeUndefined();
  });

  it("accepts authorized phone digest", async () => {
    mocks.derive.mockReturnValue(phoneDigest);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "PHONE",
        "+39000000000"
      )
    ).resolves.toBeUndefined();
  });

  it("denies unauthorized contact", async () => {
    mocks.derive.mockReturnValue("c".repeat(64));

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "other@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  });

  it("denies invalid or expired authority", async () => {
    mocks.sql.mockResolvedValue([
      {
        ...validRow,
        authority_valid: false
      }
    ]);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  });

  it("denies cross-subject binding", async () => {
    mocks.sql.mockResolvedValue([
      {
        ...validRow,
        subject_id: "OTHER_SUBJECT"
      }
    ]);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  });

  it("denies cross-onboarding binding", async () => {
    mocks.sql.mockResolvedValue([
      {
        ...validRow,
        onboarding_id: "OTHER_ONBOARDING"
      }
    ]);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  });

  it("denies ambiguous authority", async () => {
    mocks.sql.mockResolvedValue([
      validRow,
      validRow
    ]);

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  });

  it("fails closed on database failure", async () => {
    mocks.sql.mockRejectedValue(
      new Error("SYNTHETIC_DB_FAILURE")
    );

    await expect(
      assertRecoveryContactAuthority(
        authority,
        "EMAIL",
        "synthetic@example.test"
      )
    ).rejects.toThrow();

    expect(mocks.derive).not.toHaveBeenCalled();
  });
});
