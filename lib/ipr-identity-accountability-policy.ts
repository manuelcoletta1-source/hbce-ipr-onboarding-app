export const IPR_ACCOUNTABILITY_POLICY = Object.freeze({
  policyId: "HBCE-IPR-POL-001",
  version: "0.1",
  status: "CANDIDATE",
  jurisdiction: "IT",
  legalValidation: "PENDING",
  legalCertification: false,
  declarationRequired: true,
  identityVerificationRequired: true,
  declarationReplacesVerification: false,
  runtimeAuthorization: false,
  declarations: Object.freeze([
    "IDENTITY_DATA_TRUTHFUL",
    "DOCUMENT_LAWFUL_HOLDER",
    "DOCUMENT_NOT_ALTERED",
    "NO_IDENTITY_IMPERSONATION",
    "MATERIAL_CHANGES_DISCLOSURE"
  ]),
  legalReferences: Object.freeze([
    "IT_CP_ART_494",
    "IT_CP_ART_489",
    "IT_CP_ART_640",
    "IT_CC_ART_1218",
    "IT_CC_ART_2043"
  ]),
  legalReferenceApplicability:
    "SUBJECT_TO_STATUTORY_REQUIREMENTS"
} as const);

export type IprIdentityAssurance =
  | "UNVERIFIED"
  | "CONTACT_VERIFIED"
  | "IDENTITY_DECLARED"
  | "DOCUMENT_REVIEWED"
  | "IDENTITY_VERIFIED";

export function hasVerifiedIdentityAssurance(
  assurance: unknown
): boolean {
  return assurance === "IDENTITY_VERIFIED";
}

export function evaluateCandidateIdentityBoundary(
  input: unknown
) {
  const record =
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input)
      ? input as Record<string, unknown>
      : {};

  const contactVerified =
    record.emailVerified === true &&
    record.phoneVerified === true;

  const claimedIdentityVerified =
    contactVerified &&
    hasVerifiedIdentityAssurance(
      record.identityAssurance
    );

  const declarationPresent =
    record.declarationAccepted === true &&
    record.policyId ===
      IPR_ACCOUNTABILITY_POLICY.policyId &&
    record.policyVersion ===
      IPR_ACCOUNTABILITY_POLICY.version;

  return {
    contactVerified,
    claimedIdentityVerified,
    identityVerified: false,
    declarationPresent,
    sourceProofVerified: false,
    declarationSignatureVerified: false,
    legalValidation: "PENDING",
    identityGatePassed: false,
    authorityGatePassed: false,
    executionGatePassed: false,
    iprIssuanceAuthorized: false,
    runtimeAuthorization: false,
    legalCertification: false
  } as const;
}
