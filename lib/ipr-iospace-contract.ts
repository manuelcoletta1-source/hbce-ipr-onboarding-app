export const IOSPACE_PROTOCOL =
  "HBCE-IPR-IOSPACE-v1" as const;

export const MATRIX_SIX_FRAMEWORKS = [
  "UNEBDO",
  "OPC",
  "NEUROLOOP",
  "METAEXCHANGE",
  "CYBERGLOBAL",
  "IOSPACE"
] as const;

export type MatrixSixFramework =
  typeof MATRIX_SIX_FRAMEWORKS[number];

export const IOSPACE_POLICY = {
  sourceGate: 5,
  destinationGate: 6,
  runtimeIpr: "IPR-AI-0001",
  audience: "HBCE-JOKER-C2",
  scope: "JOKER_C2_ACCESS",
  handoffTtlSeconds: 300,
  singleUse: true,
  serverVerificationRequired: true,
  persistentAuthorityRequired: true,
  tenantIsolationRequired: true,
  humanAuthorizationRequired: true,
  failClosed: true,
  legalCertification: false,
  pqcQualified: false
} as const;

export type IprIospacePayload = {
  protocol: typeof IOSPACE_PROTOCOL;
  handoffId: string;
  humanIpr: string;
  subjectId: string;
  onboardingId: string;
  certificate05Id: string;
  certificate05Sha256: string;
  certificate06Id: string;
  certificate06Sha256: string;
  runtimeIpr: "IPR-AI-0001";
  audience: "HBCE-JOKER-C2";
  scope: "JOKER_C2_ACCESS";
  issuedAt: string;
  expiresAt: string;
  frameworks: typeof MATRIX_SIX_FRAMEWORKS;
  legalCertification: false;
};

export type SignedIprIospaceHandoff = {
  payload: IprIospacePayload;
  issuerKeyId: string;
  payloadSha256: string;
  signature: string;
};
