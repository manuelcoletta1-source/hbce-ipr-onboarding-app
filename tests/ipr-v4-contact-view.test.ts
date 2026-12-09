import { describe, expect, it } from "vitest";

import {
  classifyIprV4ContactView
} from "../lib/ipr-v4-contact-view";

import {
  IPR_V4_PROFILE
} from "../lib/ipr-v4-profile";

const valid = {
  ok: true,
  profile: IPR_V4_PROFILE,
  gate: 1,
  framework: "UNEBDO",
  source: "SERVER_SESSION_AUTHORITY",
  contact_status: "CONTACT_VERIFIED",
  civil_identity_verified: false,
  fiscal_identity_verified: false,
  certificate_issued: false,
  profile_activated: false,
  runtime_access_authorized: false,
  decision: "HOLD"
};

describe("IPR V4 contact display", () => {
  it("recognizes the exact server contract", () => {
    expect(
      classifyIprV4ContactView(200, valid)
    ).toBe("CONFIRMED");
  });

  it.each([
    [401, "SESSION_REQUIRED"],
    [403, "NOT_CONFIRMED"],
    [503, "UNAVAILABLE"],
    [500, "UNAVAILABLE"]
  ] as const)(
    "handles HTTP %s without positive inference",
    (status, expected) => {
      expect(
        classifyIprV4ContactView(status, valid)
      ).toBe(expected);
    }
  );

  it.each([
    null,
    [],
    {},
    "CONTACT_VERIFIED",
    { contact_status: "CONTACT_VERIFIED" },
    { ...valid, profile: "UNKNOWN" },
    { ...valid, gate: 2 },
    { ...valid, source: "CLIENT" },
    { ...valid, certificate_issued: true },
    { ...valid, profile_activated: true },
    { ...valid, civil_identity_verified: true },
    { ...valid, runtime_access_authorized: true },
    { ...valid, decision: "ALLOW" }
  ])("rejects inconsistent display data", (payload) => {
    expect(
      classifyIprV4ContactView(200, payload)
    ).toBe("UNAVAILABLE");
  });
});
