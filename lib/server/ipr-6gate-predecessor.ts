import "server-only";

import {
  createHash,
  createPrivateKey,
  createPublicKey
} from "node:crypto";

import { neon } from "@neondatabase/serverless";

import {
  CERTIFICATE_PROFILE,
  type GateNumber,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  verifyTrustedGateChain
} from "./ipr-production-chain-trust";

import {
  isV4CertificateChainEnabled,
  resolveProductionGateTrust,
  resolveProductionGate01Authority
} from "./ipr-production-gate01-authority";

export function getLabGateVerifier() {
  const url = process.env.DATABASE_URL;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    !url ||
    url !== process.env.HBCE_GATE01_LAB_DATABASE_URL
  ) {
    throw new Error("ISSUER_NOT_AUTHORIZED");
  }

  const validFrom =
    process.env.HBCE_LAB_ISSUER_VALID_FROM;

  const validUntil =
    process.env.HBCE_LAB_ISSUER_VALID_UNTIL;

  if (!validFrom || !validUntil) {
    throw new Error("ISSUER_VALIDITY_REQUIRED");
  }

  const from = Date.parse(validFrom);
  const until = Date.parse(validUntil);
  const now = Date.now();

  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    from >= until ||
    now < from ||
    now >= until
  ) {
    throw new Error("ISSUER_VALIDITY_DENIED");
  }

  if (
    process.env.HBCE_LAB_ISSUER_STATUS !== "ACTIVE"
  ) {
    throw new Error("ISSUER_STATUS_DENIED");
  }

  const pem =
    process.env.HBCE_LAB_ISSUER_PUBLIC_KEY
      ?.replace(/\\n/g, "\n").trim();

  const expectedPin =
    process.env.HBCE_LAB_ISSUER_SPKI_SHA256;

  if (
    !pem ||
    !/^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/.test(pem) ||
    !expectedPin ||
    !/^[0-9a-f]{64}$/.test(expectedPin)
  ) {
    throw new Error("ISSUER_PUBLIC_TRUST_REQUIRED");
  }

  const publicKey = createPublicKey(pem);

  if (publicKey.asymmetricKeyType !== "ed25519") {
    throw new Error("ISSUER_KEY_INVALID");
  }

  const spki = publicKey.export({
    type: "spki",
    format: "der"
  });

  const fingerprint = createHash("sha256")
    .update(spki)
    .digest("hex");

  if (fingerprint !== expectedPin) {
    throw new Error("ISSUER_TRUST_PIN_MISMATCH");
  }

  return {
    sql: neon(url),
    publicKey,
    fingerprint,
    environment: "LAB" as const,
    keyId: "HBCE-V4-PREVIEW-ISSUER-01",
    validFrom,
    validUntil
  };
}

export function getGateVerifier() {
  if (process.env.VERCEL_ENV === "production") {
    if (process.env.HBCE_GATE01_PREVIEW === "1") {
      throw new Error("ISSUER_NOT_AUTHORIZED");
    }

    if (!isV4CertificateChainEnabled()) {
      throw new Error("PRODUCTION_CHAIN_HOLD");
    }

    const trust = resolveProductionGateTrust();

    return {
      ...trust,
      sql: neon(trust.databaseUrl)
    };
  }

  return getLabGateVerifier();
}

export function getGateIssuer() {
  if (process.env.VERCEL_ENV === "production") {
    if (process.env.HBCE_GATE01_PREVIEW === "1") {
      throw new Error("ISSUER_NOT_AUTHORIZED");
    }

    if (!isV4CertificateChainEnabled()) {
      throw new Error("PRODUCTION_CHAIN_HOLD");
    }

    const authority =
      resolveProductionGate01Authority();

    return {
      ...authority,
      sql: neon(authority.databaseUrl)
    };
  }

  const trusted = getLabGateVerifier();

  const pem = process.env.HBCE_GATE01_SIGNING_KEY;

  if (!pem) {
    throw new Error("ISSUER_NOT_AUTHORIZED");
  }

  const privateKey = createPrivateKey(
    pem.replace(/\\n/g, "\n")
  );

  if (
    privateKey.type !== "private" ||
    privateKey.asymmetricKeyType !== "ed25519"
  ) {
    throw new Error("ISSUER_KEY_INVALID");
  }

  const actualPin = createHash("sha256")
    .update(createPublicKey(privateKey).export({
      type: "spki",
      format: "der"
    }))
    .digest("hex");

  if (actualPin !== trusted.fingerprint) {
    throw new Error("ISSUER_SIGNING_KEY_MISMATCH");
  }

  return {
    ...trusted,
    privateKey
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

  const issuer = getGateVerifier();

  const expectedGate = (nextGate - 1) as GateNumber;

  const { validFrom, validUntil } = issuer;

  const rows = await issuer.sql.query(`
    SELECT
      c.certificate_id,
      c.protocol_version,
      c.onboarding_id,
      c.subject_id,
      c.gate_number,
      c.issuer_key_id,
      c.evidence_sha256,
      c.payload_sha256,
      c.previous_payload_sha256,
      c.issuer_signature,
      c.issued_at
    FROM hbce_ipr_v4_certificates c
    JOIN hbce_onboardings o
      ON o.onboarding_id = c.onboarding_id
      AND o.subject_id = c.subject_id
    WHERE c.onboarding_id = $1
      AND c.subject_id = $2
      AND c.gate_number <= $3
      AND o.revocation_state = 'clear'
      AND c.issued_at <= statement_timestamp()
    ORDER BY c.gate_number
  `, [
    authority.onboardingId,
    authority.subjectId,
    expectedGate
  ]);

  if (rows.length !== expectedGate) {
    throw new Error("CERTIFICATE_CHAIN_INCOMPLETE");
  }

  const chain: SignedGateCertificate[] =
    rows.map(row => {
      if (
        row.protocol_version !== CERTIFICATE_PROFILE
      ) {
        throw new Error("CERTIFICATE_PROTOCOL_INVALID");
      }

      return {
        payload: {
          protocol: CERTIFICATE_PROFILE,
          certificateId: row.certificate_id,
          issuerKeyId: row.issuer_key_id,
          subjectId: row.subject_id,
          onboardingId: row.onboarding_id,
          gate: Number(row.gate_number) as GateNumber,
          issuedAt: new Date(row.issued_at).toISOString(),
          evidenceSha256: row.evidence_sha256,
          previousPayloadSha256:
            row.previous_payload_sha256
        },
        payloadSha256: row.payload_sha256,
        signature: row.issuer_signature
      };
    });

  const previous = chain.at(-1);

  if (
    !previous ||
    previous.payload.certificateId !== p.certificateId ||
    previous.payloadSha256 !== certificate.payloadSha256 ||
    previous.signature !== certificate.signature ||
    previous.payload.issuerKeyId !== p.issuerKeyId ||
    previous.payload.evidenceSha256 !== p.evidenceSha256 ||
    previous.payload.previousPayloadSha256 !==
      p.previousPayloadSha256 ||
    previous.payload.issuedAt !== p.issuedAt ||
    p.protocol !== CERTIFICATE_PROFILE
  ) {
    throw new Error("CERTIFICATE_REGISTRY_INVALID");
  }

  if (!verifyTrustedGateChain(
    chain,
    [{
      keyId: issuer.keyId,
      publicKey: issuer.publicKey,
      environment: issuer.environment,
      validFrom,
      validUntil,
      revoked: false
    }],
    {
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      expectedGate,
      environment: issuer.environment,
      evaluatedAt: new Date().toISOString()
    }
  )) {
    throw new Error("CERTIFICATE_CHAIN_INVALID");
  }

  return previous;
}
