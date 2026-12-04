import "server-only";

import {
  createPrivateKey,
  createPublicKey
} from "node:crypto";

import { neon } from "@neondatabase/serverless";

import {
  verifyGateCertificate,
  type GateNumber,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

export function getGateIssuer() {
  const url = process.env.DATABASE_URL;
  const pem = process.env.HBCE_GATE01_SIGNING_KEY;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !url ||
    url !== process.env.HBCE_GATE01_LAB_DATABASE_URL ||
    !pem
  ) {
    throw new Error("ISSUER_NOT_AUTHORIZED");
  }

  const privateKey = createPrivateKey(
    pem.replace(/\\n/g, "\n")
  );

  return {
    sql: neon(url),
    privateKey,
    publicKey: createPublicKey(privateKey),
    keyId: "HBCE-V4-PREVIEW-ISSUER-01"
  };
}

export async function requirePreviousGateCertificate(
  authority: OnboardingSessionAuthority,
  nextGate: 2 | 3 | 4 | 5 | 6,
  input: unknown
): Promise<SignedGateCertificate> {
  if (
    authority.issuedState !== "CONTACT_VERIFIED" ||
    !input ||
    typeof input !== "object"
  ) {
    throw new Error("CERTIFICATE_REQUIRED");
  }

  const certificate = input as SignedGateCertificate;
  const p = certificate.payload;

  if (
    !p ||
    p.gate !== nextGate - 1 ||
    p.subjectId !== authority.subjectId ||
    p.onboardingId !== authority.onboardingId
  ) {
    throw new Error("CERTIFICATE_BINDING_INVALID");
  }

  const issuer = getGateIssuer();

  const rows = await issuer.sql.query(`
    SELECT c.*
    FROM hbce_ipr_v4_certificates c
    JOIN hbce_onboardings o
      ON o.onboarding_id = c.onboarding_id
      AND o.subject_id = c.subject_id
    WHERE c.certificate_id = $1
      AND c.onboarding_id = $2
      AND c.subject_id = $3
      AND c.gate_number = $4
      AND o.revocation_state = 'clear'
      AND c.issued_at <= statement_timestamp()
  `, [
    p.certificateId,
    authority.onboardingId,
    authority.subjectId,
    nextGate - 1
  ]);

  const row = rows[0];

  if (
    rows.length !== 1 ||
    !row ||
    row.issuer_key_id !== issuer.keyId ||
    row.payload_sha256 !== certificate.payloadSha256 ||
    row.issuer_signature !== certificate.signature ||
    row.evidence_sha256 !== p.evidenceSha256 ||
    row.previous_payload_sha256 !== p.previousPayloadSha256 ||
    new Date(row.issued_at).toISOString() !== p.issuedAt
  ) {
    throw new Error("CERTIFICATE_REGISTRY_INVALID");
  }

  if (!verifyGateCertificate(
    certificate,
    issuer.publicKey,
    {
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      issuerKeyId: issuer.keyId,
      gate: (nextGate - 1) as GateNumber,
      previousPayloadSha256:
        row.previous_payload_sha256
    }
  )) {
    throw new Error("CERTIFICATE_SIGNATURE_INVALID");
  }

  return certificate;
}
