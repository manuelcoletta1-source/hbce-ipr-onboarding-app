import {
  describe,
  expect,
  it
} from "vitest";

import {
  evaluateIdentityIntake
} from "../lib/ipr-identity-intake-contract";

const today = "2026-12-02";

const fixture = {
  first_name: "Mario",
  last_name: "Esempio",
  date_of_birth: "1990-01-01",
  nationality: "IT",
  residence_country: "IT",
  document_type: "CIE",
  document_issuer_country: "IT"
};

function assertNoAuthority(
  output: ReturnType<typeof evaluateIdentityIntake>
) {
  expect(output.identityAssurance).toBe("UNVERIFIED");
  expect(output.identityVerified).toBe(false);
  expect(output.sourceProofVerified).toBe(false);
  expect(output.persistenceConfirmed).toBe(false);
  expect(output.identityGatePassed).toBe(false);
  expect(output.authorityGatePassed).toBe(false);
  expect(output.executionGatePassed).toBe(false);
  expect(output.iprIssuanceAuthorized).toBe(false);
  expect(output.runtimeAuthorization).toBe(false);
  expect(output.legalCertification).toBe(false);
}

describe("IPR deterministic identity intake", () => {
  it("accepts format without granting authority", () => {
    const output =
      evaluateIdentityIntake(fixture, today);

    expect(output.valid).toBe(true);
    expect(output.reason).toBe(
      "DECLARATION_FORMAT_ACCEPTED"
    );

    assertNoAuthority(output);
  });

  it.each([
    null,
    undefined,
    [],
    "",
    42,
    {},
    new Date()
  ])("rejects malformed input %s", (input) => {
    const output =
      evaluateIdentityIntake(input, today);

    expect(output.valid).toBe(false);
    assertNoAuthority(output);
  });

  it.each([
    { first_name: "" },
    { first_name: " Mario" },
    { first_name: "123" },
    { first_name: "A".repeat(121) },
    { last_name: "Esempio\n" },
    { last_name: "A\u0000B" },
    { last_name: "A\u202EB" },
    { date_of_birth: "2027-01-01" },
    { date_of_birth: "1990-02-30" },
    { date_of_birth: "1990-1-1" },
    { date_of_birth: "0000-01-01" },
    { nationality: "ita" },
    { nationality: "IT\n" },
    { residence_country: "it" },
    { document_issuer_country: "FR" },
    { document_type: "UNKNOWN" },
    { document_type: true },
    { identity_verified: true },
    { ipr_issuance_authorized: true },
    { runtimeAuthorization: true },
    { subject_id: "foreign-subject" },
    { tenant_id: "foreign-tenant" },
    { document_hash: "a".repeat(64) }
  ])("rejects invalid field %j", (patch) => {
    const output = evaluateIdentityIntake(
      { ...fixture, ...patch },
      today
    );

    expect(output.valid).toBe(false);
    assertNoAuthority(output);
  });

  it.each(Object.keys(fixture))(
    "rejects missing field %s",
    (field) => {
      const input: Record<string, unknown> = {
        ...fixture
      };

      delete input[field];

      const output =
        evaluateIdentityIntake(input, today);

      expect(output.valid).toBe(false);
      assertNoAuthority(output);
    }
  );

  it("accepts international name formats", () => {
    const output = evaluateIdentityIntake({
      ...fixture,
      first_name: "Élodie",
      last_name: "O’Connor"
    }, today);

    expect(output.valid).toBe(true);
    assertNoAuthority(output);
  });

  it("accepts passport format without verifying it", () => {
    const output = evaluateIdentityIntake({
      ...fixture,
      document_type: "PASSPORT",
      document_issuer_country: "FR"
    }, today);

    expect(output.valid).toBe(true);
    assertNoAuthority(output);
  });

  it("rejects invalid reference date", () => {
    expect(
      evaluateIdentityIntake(
        fixture,
        "2026-02-30"
      ).valid
    ).toBe(false);
  });

  it("rejects accessor fields without executing them", () => {
    let executed = false;

    const input = {
      ...fixture,
      get first_name() {
        executed = true;
        return "Mario";
      }
    };

    expect(
      evaluateIdentityIntake(input, today).valid
    ).toBe(false);

    expect(executed).toBe(false);
  });

  it("rejects inherited identity fields", () => {
    const input = Object.create(fixture);

    expect(
      evaluateIdentityIntake(input, today).valid
    ).toBe(false);
  });

  it("rejects symbol fields", () => {
    const input = {
      ...fixture,
      [Symbol("authority")]: true
    };

    expect(
      evaluateIdentityIntake(input, today).valid
    ).toBe(false);
  });

  it("rejects non-enumerable identity fields", () => {
    const input = { ...fixture };

    Object.defineProperty(input, "first_name", {
      enumerable: false
    });

    expect(
      evaluateIdentityIntake(input, today).valid
    ).toBe(false);
  });

  it("fails closed on malformed proxy input", () => {
    const input = new Proxy(fixture, {
      ownKeys() {
        throw new Error("invalid input");
      }
    });

    const output =
      evaluateIdentityIntake(input, today);

    expect(output.valid).toBe(false);
    assertNoAuthority(output);
  });

  it("does not echo personal data", () => {
    const output = JSON.stringify(
      evaluateIdentityIntake(fixture, today)
    );

    for (const value of [
      fixture.first_name,
      fixture.last_name,
      fixture.date_of_birth
    ]) {
      expect(output).not.toContain(value);
    }
  });
});
