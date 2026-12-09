import { describe, expect, it } from "vitest";

import {
  IPR_V4_GATES,
  IPR_V4_PHOTO_POSITIONS,
  IPR_V4_AUTHORITY_RESULTS,
  getIprV4ProfileManifest
} from "../lib/ipr-v4-profile";

describe("IPR V4 candidate", () => {
  it("defines six ordered gates", () => {
    expect(IPR_V4_GATES.map(g => g.number))
      .toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("maps MATRIX-SIX", () => {
    expect(IPR_V4_GATES.map(g => g.framework))
      .toEqual([
        "UNEBDO", "OPC", "NEUROLOOP",
        "METAEXCHANGE", "CYBERGLOBAL", "IOSPACE"
      ]);
  });

  it("defines six certificate references", () => {
    expect(IPR_V4_GATES.map(g => g.certificate))
      .toEqual([
        "CERT-01", "CERT-02", "CERT-03",
        "CERT-04", "CERT-05", "CERT-06"
      ]);
  });

  it("preserves predecessor order", () => {
    expect(IPR_V4_GATES.map(g => g.previous))
      .toEqual([null, 1, 2, 3, 4, 5]);
  });

  it("defines three static photos", () => {
    expect(IPR_V4_PHOTO_POSITIONS)
      .toEqual(["FRONT", "LEFT_PROFILE", "RIGHT_PROFILE"]);
  });

  it("distinguishes institutional results", () => {
    expect(IPR_V4_AUTHORITY_RESULTS)
      .toEqual([
        "CONFIRMED", "NOT_CONFIRMED",
        "UNAVAILABLE", "NOT_CONFIGURED"
      ]);
  });

  it("does not grant authority", () => {
    const m = getIprV4ProfileManifest();

    expect(m.status).toBe("CANDIDATE_NOT_ACTIVATED");
    expect(m.static_photos_prove_liveness).toBe(false);
    expect(m.institutional_sources_configured).toBe(false);
    expect(m.production_issuance_authorized).toBe(false);
    expect(m.runtime_access_authorized).toBe(false);
    expect(m.legacy_conversion_authorized).toBe(false);
    expect(m.raw_personal_data_public).toBe(false);
    expect(m.default_decision).toBe("HOLD");
  });
});
