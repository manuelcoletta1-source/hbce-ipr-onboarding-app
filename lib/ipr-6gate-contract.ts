export const IPR_6GATE_CONTRACT = Object.freeze({
  contractId: "HBCE-IPR-6GATE-001",
  version: "0.1",
  protocol: "HBCE-IPR-RELEASE-v4",
  status: "CANDIDATE",
  releaseAuthorized: false,
  runtimeActivation: false,
  persistence: "NEON_POSTGRESQL",
  failClosed: true,
  videoRequired: false,
  automatedFaceMatchRequired: false,
  independentIdentityVerificationRequired: true,
  humanAuthorizationRequired: true,
  operationalCertificatePhase: 5
} as const);

export const IPR_6GATE_DEFINITIONS = [
  {
    gate: 1,
    code: "CONTACT_REGISTRATION",
    route: "/onboarding/phase-1",
    requires: [
      "FIRST_NAME",
      "LAST_NAME",
      "EMAIL_OTP_VERIFIED",
      "PHONE_OTP_VERIFIED"
    ]
  },
  {
    gate: 2,
    code: "FISCAL_DOCUMENT",
    route: "/onboarding/phase-2",
    requires: [
      "FISCAL_FRONT",
      "FISCAL_BACK"
    ]
  },
  {
    gate: 3,
    code: "OFFICIAL_ID_DOCUMENT",
    route: "/onboarding/phase-3",
    requires: [
      "CIE_FRONT",
      "CIE_BACK"
    ]
  },
  {
    gate: 4,
    code: "PHOTO3_CUSTODY",
    route: "/onboarding/photo-video",
    requires: [
      "PHOTO_FRONT",
      "PHOTO_LEFT",
      "PHOTO_RIGHT",
      "CUSTODY_COMPLETE"
    ]
  },
  {
    gate: 5,
    code: "OPERATIONAL_CERTIFICATION",
    route: "/onboarding/phase-5",
    requires: [
      "POLICY_ACCEPTED",
      "IDENTITY_VERIFIED",
      "HUMAN_ISSUANCE_AUTHORIZED",
      "IPR_CARD_ISSUED",
      "CERTIFICATE_ACTIVE",
      "CERTIFICATE_AUTHENTICATED",
      "CCL_EVIDENCE_VALID",
      "REVOCATION_CLEAR"
    ]
  },
  {
    gate: 6,
    code: "JOKER_C2_ACCESS",
    route: "/access/joker-c2",
    requires: [
      "TRUSTED_SESSION",
      "CANONICAL_SUBJECT_BINDING",
      "CERTIFICATE_VALID",
      "RUNTIME_AUTHORIZATION"
    ]
  }
] as const;

export type Ipr6GateNumber =
  1 | 2 | 3 | 4 | 5 | 6;

export function getNextIpr6Gate(
  completed: unknown
): Ipr6GateNumber | null {
  if (!Array.isArray(completed)) {
    return null;
  }

  if (completed.length > 6) {
    return null;
  }

  for (let i = 0; i < completed.length; i++) {
    if (completed[i] !== i + 1) {
      return null;
    }
  }

  if (completed.length === 6) {
    return null;
  }

  return (completed.length + 1) as Ipr6GateNumber;
}
