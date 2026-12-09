import { describe, expect, it } from "vitest";

import {
  getIprStartDestination,
  normalizeIprV4ContactInput
} from "../lib/ipr-v4-contact-intake";

describe("IPR V4 contact intake", () => {
  it("uses the native V4 destination explicitly", () => {
    expect(
      getIprStartDestination("v4")
    ).toBe("/onboarding/v4");
  });

  it.each([
    undefined,
    null,
    "v3",
    "unknown",
    "https://example.invalid",
    "//example.invalid",
    ["v4"]
  ])("preserves the legacy default", profile => {
    expect(
      getIprStartDestination(profile)
    ).toBe("/onboarding/phase-1");
  });

  it("normalizes synthetic contact input", () => {
    expect(
      normalizeIprV4ContactInput(
        " TEST@EXAMPLE.INVALID ",
        "+39 000-000-0000"
      )
    ).toEqual({
      email: "test@example.invalid",
      phone: "+390000000000"
    });
  });

  it.each([
    "",
    "invalid",
    "a b@example.invalid",
    "a@@example.invalid",
    "a".repeat(255) + "@example.invalid"
  ])("rejects malformed email input", email => {
    expect(
      normalizeIprV4ContactInput(
        email,
        "+390000000000"
      )
    ).toBeNull();
  });

  it.each([
    "",
    "123456",
    "+0123456789",
    "+3912",
    "+391234567890123456",
    "+39abcdef"
  ])("rejects malformed phone input", phone => {
    expect(
      normalizeIprV4ContactInput(
        "test@example.invalid",
        phone
      )
    ).toBeNull();
  });

  it("does not construct verification evidence", () => {
    const input =
      normalizeIprV4ContactInput(
        "test@example.invalid",
        "+390000000000"
      );

    expect(input).not.toBeNull();

    expect(Object.keys(input ?? {}).sort())
      .toEqual(["email", "phone"]);

    expect(input)
      .not.toHaveProperty("certificate_issued");

    expect(input)
      .not.toHaveProperty("contact_verified");
  });
});
