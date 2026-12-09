/**
 * Candidate profile only.
 * Not an authentication or authorization source.
 */

export const IPR_V4_PROFILE =
  "HBCE-IPR-EU-MIN-V4-CANDIDATE" as const;

export const IPR_V4_GATES = [
  {
    number: 1,
    framework: "UNEBDO",
    code: "CONTACT_VERIFICATION",
    certificate: "CERT-01",
    previous: null,
    evidence: [
      "SERVER_VERIFIED_EMAIL",
      "SERVER_VERIFIED_PHONE"
    ]
  },
  {
    number: 2,
    framework: "OPC",
    code: "FISCAL_IDENTITY",
    certificate: "CERT-02",
    previous: 1,
    evidence: [
      "APPROVED_FISCAL_DATA_POLICY",
      "AUTHORIZED_FISCAL_SOURCE_RESULT"
    ]
  },
  {
    number: 3,
    framework: "NEUROLOOP",
    code: "CIVIL_IDENTITY",
    certificate: "CERT-03",
    previous: 2,
    evidence: [
      "APPROVED_IDENTITY_METHOD",
      "TRUSTED_IDENTITY_SOURCE_RESULT"
    ]
  },
  {
    number: 4,
    framework: "METAEXCHANGE",
    code: "PHOTO_EVIDENCE",
    certificate: "CERT-04",
    previous: 3,
    evidence: [
      "APPROVED_PHOTO_APPLICABILITY",
      "AUTHORIZED_CUSTODY_RESULT"
    ]
  },
  {
    number: 5,
    framework: "CYBERGLOBAL",
    code: "CONTRACT_AND_AUTHORITY",
    certificate: "CERT-05",
    previous: 4,
    evidence: [
      "VERSIONED_CONTRACT_ACCEPTANCE",
      "VERSIONED_POLICY_ACCEPTANCE",
      "AUTHENTICATED_OPERATOR_DECISION",
      "SERVER_CONTROLLED_ISSUANCE"
    ]
  },
  {
    number: 6,
    framework: "IOSPACE",
    code: "GOVERNED_ACCESS",
    certificate: "CERT-06",
    previous: 5,
    evidence: [
      "TRUSTED_CERTIFICATE_VERIFICATION",
      "REVOCATION_AND_EXPIRY_CHECK",
      "TENANT_AND_SESSION_BINDING",
      "SERVER_SIDE_ACCESS_DECISION"
    ]
  }
] as const;

export const IPR_V4_PHOTO_POSITIONS = [
  "FRONT",
  "LEFT_PROFILE",
  "RIGHT_PROFILE"
] as const;

export const IPR_V4_AUTHORITY_RESULTS = [
  "CONFIRMED",
  "NOT_CONFIRMED",
  "UNAVAILABLE",
  "NOT_CONFIGURED"
] as const;

export function getIprV4ProfileManifest() {
  return {
    profile: IPR_V4_PROFILE,
    status: "CANDIDATE_NOT_ACTIVATED",
    gate_count: IPR_V4_GATES.length,
    gates: IPR_V4_GATES,
    proposed_photo_positions: IPR_V4_PHOTO_POSITIONS,
    static_photos_prove_liveness: false,
    institutional_sources_configured: false,
    production_issuance_authorized: false,
    runtime_access_authorized: false,
    legacy_conversion_authorized: false,
    raw_personal_data_public: false,
    default_decision: "HOLD"
  } as const;
}
