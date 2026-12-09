import { IPR_V4_PROFILE } from "./ipr-v4-profile";

export const IPR_V4_IDENTITY_POLICY =
  "HBCE-ZT-001-V0.3-R3.1" as const;

export const IPR_V4_CUSTOMER_PROFILES = [
  "INDIVIDUAL_PROFESSIONAL",
  "COMPANY_REPRESENTATIVE",
  "ORGANIZATION_USER"
] as const;

export type IprV4CustomerProfile =
  typeof IPR_V4_CUSTOMER_PROFILES[number];

export const IPR_V4_PROPOSED_APPLICABILITY = {
  INDIVIDUAL_PROFESSIONAL: {
    fiscal_identity: "CONDITIONAL",
    civil_identity: "REQUIRED"
  },
  COMPANY_REPRESENTATIVE: {
    fiscal_identity: "CONDITIONAL",
    civil_identity: "REQUIRED"
  },
  ORGANIZATION_USER: {
    fiscal_identity: "PROPOSED_NOT_REQUIRED",
    civil_identity: "CONDITIONAL"
  }
} as const satisfies Record<
  IprV4CustomerProfile,
  {
    fiscal_identity:
      | "CONDITIONAL"
      | "PROPOSED_NOT_REQUIRED";

    civil_identity:
      | "REQUIRED"
      | "CONDITIONAL";
  }
>;

export const IPR_V4_INSTITUTIONAL_SOURCES = [
  {
    gate: 2,
    framework: "OPC",
    certificate: "CERT-02",
    jurisdiction: "IT",
    proposed_source:
      "AGENZIA_DELLE_ENTRATE",
    verification_scope:
      "FISCAL_IDENTITY_MATCH",
    configuration: "NOT_CONFIGURED",
    public_form_is_authorized_api: false,
    health_card_validation: false
  },
  {
    gate: 3,
    framework: "NEUROLOOP",
    certificate: "CERT-03",
    jurisdiction: "IT",
    proposed_source:
      "ENTRA_CON_CIE",
    verification_scope:
      "FEDERATED_CIVIL_IDENTITY",
    configuration: "NOT_CONFIGURED",
    federation_approved: false,
    document_upload_proves_identity: false
  }
] as const;

/**
 * Candidate policy description only.
 * No authorization is derived from these values.
 */

export function getIprV4IdentityPolicyManifest() {
  return {
    profile: IPR_V4_PROFILE,
    policy_reference: IPR_V4_IDENTITY_POLICY,
    policy_status: "APPROVAL_PENDING",

    customer_profiles:
      IPR_V4_CUSTOMER_PROFILES,

    proposed_applicability:
      IPR_V4_PROPOSED_APPLICABILITY,

    sources: IPR_V4_INSTITUTIONAL_SOURCES,

    effective_applicability: "UNDETERMINED",

    collection_authorized: false,

    fiscal_identity_verified: false,
    civil_identity_verified: false,

    health_card_collection: "SUSPENDED",
    cie_image_collection: "SUSPENDED",
    photo_collection: "SUSPENDED",

    not_required_is_authentication: false,

    certificate_issuance_authorized: false,
    runtime_access_authorized: false,

    decision: "HOLD"
  } as const;
}
