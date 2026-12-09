import { describe, expect, it } from "vitest";

import {
  IPR_V4_CUSTOMER_PROFILES,
  IPR_V4_PROPOSED_APPLICABILITY,
  IPR_V4_INSTITUTIONAL_SOURCES,
  getIprV4IdentityPolicyManifest
} from "../lib/ipr-v4-identity-policy";

describe("IPR V4 EU identity policy", () => {
  it("defines three candidate B2B profiles", () => {
    expect(IPR_V4_CUSTOMER_PROFILES)
      .toEqual([
        "INDIVIDUAL_PROFESSIONAL",
        "COMPANY_REPRESENTATIVE",
        "ORGANIZATION_USER"
      ]);
  });

  it.each(IPR_V4_CUSTOMER_PROFILES)(
    "defines proposed applicability for %s",
    profile => {
      expect(
        IPR_V4_PROPOSED_APPLICABILITY[profile]
      ).toBeDefined();
    }
  );

  it("limits fiscal data by customer purpose", () => {
    expect(
      IPR_V4_PROPOSED_APPLICABILITY
        .ORGANIZATION_USER
        .fiscal_identity
    ).toBe("PROPOSED_NOT_REQUIRED");
  });

  it("does not make the candidate policy effective", () => {
    const m = getIprV4IdentityPolicyManifest();

    expect(m.policy_status)
      .toBe("APPROVAL_PENDING");

    expect(m.effective_applicability)
      .toBe("UNDETERMINED");

    expect(m.collection_authorized)
      .toBe(false);
  });

  it("defines distinct fiscal and civil sources", () => {
    expect(
      IPR_V4_INSTITUTIONAL_SOURCES.map(
        source => source.gate
      )
    ).toEqual([2, 3]);

    expect(
      IPR_V4_INSTITUTIONAL_SOURCES.map(
        source => source.proposed_source
      )
    ).toEqual([
      "AGENZIA_DELLE_ENTRATE",
      "ENTRA_CON_CIE"
    ]);
  });

  it("does not claim configured institutional access", () => {
    for (
      const source of IPR_V4_INSTITUTIONAL_SOURCES
    ) {
      expect(source.configuration)
        .toBe("NOT_CONFIGURED");
    }
  });

  it("does not confuse fiscal and health-card validation", () => {
    expect(
      IPR_V4_INSTITUTIONAL_SOURCES[0]
        .health_card_validation
    ).toBe(false);

    expect(
      IPR_V4_INSTITUTIONAL_SOURCES[0]
        .public_form_is_authorized_api
    ).toBe(false);
  });

  it("does not confuse CIE upload and verified identity", () => {
    expect(
      IPR_V4_INSTITUTIONAL_SOURCES[1]
        .document_upload_proves_identity
    ).toBe(false);

    expect(
      IPR_V4_INSTITUTIONAL_SOURCES[1]
        .federation_approved
    ).toBe(false);
  });

  it("suspends unapproved personal data collection", () => {
    const m = getIprV4IdentityPolicyManifest();

    expect(m.health_card_collection)
      .toBe("SUSPENDED");

    expect(m.cie_image_collection)
      .toBe("SUSPENDED");

    expect(m.photo_collection)
      .toBe("SUSPENDED");
  });

  it("does not convert applicability into authentication", () => {
    const m = getIprV4IdentityPolicyManifest();

    expect(m.not_required_is_authentication)
      .toBe(false);

    expect(m.fiscal_identity_verified)
      .toBe(false);

    expect(m.civil_identity_verified)
      .toBe(false);
  });

  it("does not grant certificate or runtime authority", () => {
    const m = getIprV4IdentityPolicyManifest();

    expect(m.certificate_issuance_authorized)
      .toBe(false);

    expect(m.runtime_access_authorized)
      .toBe(false);

    expect(m.decision).toBe("HOLD");
  });
});
