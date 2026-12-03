import {
  describe,
  expect,
  it,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL,
  ATOMIC_LOCK_KEY_SQL,
  ATOMIC_INSERT_PRIVATE_DECLARATION_SQL,
  PRIVATE_CUSTODY_ATOMIC_LOCK_ORDER
} from "../lib/server/ipr-private-custody-atomic-sql";

describe("IPR atomic custody SQL contract", () => {
  it("defines immutable lock order", () => {
    expect(
      PRIVATE_CUSTODY_ATOMIC_LOCK_ORDER
    ).toEqual([
      "ONBOARDING",
      "SESSION",
      "KEY",
      "DECLARATION"
    ]);

    expect(
      Object.isFrozen(
        PRIVATE_CUSTODY_ATOMIC_LOCK_ORDER
      )
    ).toBe(true);
  });

  it.each([
    ATOMIC_LOCK_ONBOARDING_SQL,
    ATOMIC_LOCK_SESSION_SQL,
    ATOMIC_LOCK_KEY_SQL
  ])("requires a row lock", sql => {
    expect(sql).toContain("FOR UPDATE");
  });

  it("binds the key lock to its exact scope", () => {
    expect(ATOMIC_LOCK_KEY_SQL).toContain(
      "key_id = $1"
    );

    expect(ATOMIC_LOCK_KEY_SQL).toContain(
      "onboarding_id = $2"
    );

    expect(ATOMIC_LOCK_KEY_SQL).toContain(
      "subject_id = $3"
    );
  });

  it("requires the same key at final insertion", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain("k.key_id = $6");
  });

  it("requires subject and onboarding binding", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(
      "k.onboarding_id = s.onboarding_id"
    );

    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(
      "k.subject_id = s.subject_id"
    );
  });

  it("accepts only an active key", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain("k.key_state = 'ACTIVE'");
  });

  it("requires the current lifecycle event", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain("e.revision = k.revision");

    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(
      "e.resulting_state = k.key_state"
    );
  });

  it("checks validity at final statement time", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(
      "k.valid_from <= statement_timestamp()"
    );

    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(
      "k.valid_until > statement_timestamp()"
    );
  });

  it.each([
    "k.profile = 'HBCE-IPR-CUSTODY-KEY-1.0'",
    "k.algorithm = 'AES-256-GCM'",
    "k.purpose = 'IPR_PRIVATE_IDENTITY_CUSTODY'",
    "k.environment = 'LOCAL_TEST'"
  ])("requires exact profile predicate", predicate => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain(predicate);
  });

  it("preserves ten insertion parameters", () => {
    const actual = new Set(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
        .match(/\$\d+/g)
    );

    expect(actual).toEqual(
      new Set(
        Array.from(
          { length: 10 },
          (_, i) => `$${i + 1}`
        )
      )
    );
  });

  it("does not expose material reference", () => {
    expect(ATOMIC_LOCK_KEY_SQL)
      .not.toContain("material_reference");

    expect(ATOMIC_INSERT_PRIVATE_DECLARATION_SQL)
      .not.toContain("material_reference");
  });

  it("preserves contact verification requirement", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain("CONTACT_VERIFIED");
  });

  it("preserves conflict denial", () => {
    expect(
      ATOMIC_INSERT_PRIVATE_DECLARATION_SQL
    ).toContain("ON CONFLICT DO NOTHING");
  });
});
