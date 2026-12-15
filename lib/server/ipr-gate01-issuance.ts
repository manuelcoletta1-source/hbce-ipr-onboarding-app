import "server-only";

import {
  randomUUID,
  createPublicKey,
  type KeyObject
} from "node:crypto";

import {
  CERTIFICATE_PROFILE,
  signGateCertificate,
  verifyGateCertificate,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import {
  fingerprintPublicKey
} from "./hbce-ccl-signature-verifier";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

export type Gate01Registration = Readonly<{
  firstName: string;
  lastName: string;
}>;

export type Gate01IssuanceDependencies = {
  resolveIssuer(): Promise<{
    keyId: string;
    privateKey: KeyObject;
    publicKey: KeyObject;
  } | null>;

  commitRegistrationAndCertificate(
    input: Readonly<{
      authority: OnboardingSessionAuthority;
      registration: Gate01Registration;
      buildCertificate(
        evidenceSha256: string
      ): SignedGateCertificate;
    }>
  ): Promise<{
    committed: true;
    certificate: SignedGateCertificate;
  } | null>;
};

export function parseGate01Registration(
  input: unknown
): Gate01Registration {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("REGISTRATION_INVALID");
  }

  const record =
    input as Record<string, unknown>;

  const keys = Object.keys(record).sort();

  if (
    keys.length !== 2 ||
    keys[0] !== "firstName" ||
    keys[1] !== "lastName"
  ) {
    throw new Error("REGISTRATION_INVALID");
  }

  function name(value: unknown): string {
    if (typeof value !== "string") {
      throw new Error("REGISTRATION_INVALID");
    }

    const normalized = value
      .normalize("NFC")
      .trim()
      .replace(/ +/g, " ");

    if (
      normalized.length < 1 ||
      normalized.length > 100 ||
      !/\p{L}/u.test(normalized) ||
      !/^[\p{L}\p{M} .'\u2019-]+$/u.test(
        normalized
      )
    ) {
      throw new Error("REGISTRATION_INVALID");
    }

    return normalized;
  }

  return Object.freeze({
    firstName: name(record.firstName),
    lastName: name(record.lastName)
  });
}

export async function issueGate01Certificate(
  authority: OnboardingSessionAuthority,
  input: unknown,
  dependencies: Gate01IssuanceDependencies
): Promise<SignedGateCertificate> {

  if (
    authority.issuedState !== "CONTACT_VERIFIED"
  ) {
    throw new Error("CONTACT_AUTHORITY_REQUIRED");
  }

  const registration =
    parseGate01Registration(input);

  const issuer =
    await dependencies.resolveIssuer();

  if (!issuer) {
    throw new Error("TRUSTED_ISSUER_UNAVAILABLE");
  }

  if (
    issuer.privateKey.type !== "private" ||
    issuer.privateKey.asymmetricKeyType !== "ed25519" ||
    fingerprintPublicKey("Ed25519", createPublicKey(issuer.privateKey)) !==
      fingerprintPublicKey("Ed25519", issuer.publicKey)
  ) {
    throw new Error("ISSUER_KEY_PAIR_MISMATCH");
  }

  let proposed: SignedGateCertificate | null = null;

  const result =
    await dependencies.commitRegistrationAndCertificate({
      authority,
      registration,

      buildCertificate(evidenceSha256) {
        if (proposed) {
          throw new Error(
            "CERTIFICATE_ALREADY_PREPARED"
          );
        }

        const certificate = signGateCertificate({
          protocol: CERTIFICATE_PROFILE,
          certificateId: `cert_${randomUUID()}`,
          issuerKeyId: issuer.keyId,
          subjectId: authority.subjectId,
          onboardingId: authority.onboardingId,
          gate: 1,
          issuedAt: new Date().toISOString(),
          evidenceSha256,
          previousPayloadSha256: null
        }, issuer.privateKey);

        if (!verifyGateCertificate(
          certificate,
          issuer.publicKey,
          {
            subjectId: authority.subjectId,
            onboardingId: authority.onboardingId,
            issuerKeyId: issuer.keyId,
            gate: 1,
            previousPayloadSha256: null
          }
        )) {
          throw new Error("CERTIFICATE_PRECOMMIT_DENIED");
        }

        proposed = Object.freeze({
          ...certificate,
          payload: Object.freeze({...certificate.payload})
        });

        return proposed;
      }
    });

  if (
    !result ||
    result.committed !== true
  ) {
    throw new Error(
      "CERTIFICATE_PERSISTENCE_UNCONFIRMED"
    );
  }

  if (!verifyGateCertificate(
    result.certificate,
    issuer.publicKey,
    {
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      issuerKeyId: issuer.keyId,
      gate: 1,
      previousPayloadSha256: null
    }
  )) {
    throw new Error(
      "CERTIFICATE_INTEGRITY_UNCONFIRMED"
    );
  }

  const prepared =
    proposed as SignedGateCertificate | null;

  if (
    !prepared ||
    result.certificate.payloadSha256 !==
      prepared.payloadSha256 ||
    result.certificate.signature !==
      prepared.signature
  ) {
    throw new Error(
      "CERTIFICATE_PERSISTENCE_MISMATCH"
    );
  }

  return result.certificate;
}
