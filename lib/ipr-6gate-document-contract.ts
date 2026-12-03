export const IPR_DOCUMENT_CONTRACT = Object.freeze({
  id: "HBCE-IPR-DOC-001",
  version: "0.1",
  status: "CANDIDATE",
  protocol: "HBCE-IPR-RELEASE-v4",
  privateCustodyRequired: true,
  publicRawDataAllowed: false,
  sourceVerificationRequired: true
} as const);

export const IPR_DOCUMENT_REQUIREMENTS = Object.freeze({
  2: Object.freeze([
    "FISCAL_FRONT",
    "FISCAL_BACK"
  ] as const),
  3: Object.freeze([
    "CIE_FRONT",
    "CIE_BACK"
  ] as const)
});

export function evaluateDocumentEvidenceKinds(
  gate: unknown,
  kinds: unknown
) {
  const valid =
    (gate === 2 || gate === 3) &&
    Array.isArray(kinds) &&
    kinds.length === 2 &&
    IPR_DOCUMENT_REQUIREMENTS[gate].every(
      kind => kinds.includes(kind)
    );

  return {
    evidenceKindsValid: valid,
    custodyConfirmed: false,
    sourceProofVerified: false,
    identityVerified: false,
    gatePassed: false,
    issuanceAuthorized: false,
    runtimeAuthorized: false
  } as const;
}
