import "server-only";

import type { KeyObject } from "node:crypto";
import { signExactBytes, verifyExactBytes } from "./hbce-crypto-provider";
import { digestRefSha256 } from "./hbce-ccl-signing-input";

import { stableStringify } from "../ipr-certificate-chain";

export const CERTIFICATE_PROFILE =
  "HBCE-IPR-RELEASE-v4" as const;

export type GateNumber = 1 | 2 | 3 | 4 | 5 | 6;

export type CertificatePayload = {
  readonly protocol: typeof CERTIFICATE_PROFILE;
  readonly certificateId: string;
  readonly issuerKeyId: string;
  readonly subjectId: string;
  readonly onboardingId: string;
  readonly gate: GateNumber;
  readonly issuedAt: string;
  readonly evidenceSha256: string;
  readonly previousPayloadSha256: string | null;
};

export type SignedGateCertificate = {
  readonly payload: CertificatePayload;
  readonly payloadSha256: string;
  readonly signature: string;
};

const digestPattern = /^[0-9a-f]{64}$/;
const idPattern = /^[A-Za-z0-9._:-]{1,160}$/;

const requiredKeys = [
  "protocol",
  "certificateId",
  "issuerKeyId",
  "subjectId",
  "onboardingId",
  "gate",
  "issuedAt",
  "evidenceSha256",
  "previousPayloadSha256"
].sort();

function validPayload(
  value: unknown
): value is CertificatePayload {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return false;

  const p = value as CertificatePayload;

  const keys = Object.keys(p).sort();

  if (
    keys.length !== requiredKeys.length ||
    keys.some((key, i) => key !== requiredKeys[i])
  ) return false;

  if (p.protocol !== CERTIFICATE_PROFILE)
    return false;

  if (![1, 2, 3, 4, 5, 6].includes(p.gate))
    return false;

  for (const id of [
    p.certificateId,
    p.issuerKeyId,
    p.subjectId,
    p.onboardingId
  ]) {
    if (
      typeof id !== "string" ||
      !idPattern.test(id)
    ) return false;
  }

  if (
    typeof p.evidenceSha256 !== "string" ||
    !digestPattern.test(p.evidenceSha256)
  ) return false;

  if (typeof p.issuedAt !== "string")
    return false;

  const date = new Date(p.issuedAt);

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString() !== p.issuedAt
  ) return false;

  if (p.gate === 1)
    return p.previousPayloadSha256 === null;

  return (
    typeof p.previousPayloadSha256 === "string" &&
    digestPattern.test(p.previousPayloadSha256)
  );
}

function signingBytes(
  payload: CertificatePayload
): Buffer {
  return Buffer.from(
    "HBCE-IPR-CERTIFICATE-v4\n" +
    stableStringify(payload),
    "utf8"
  );
}

export function signGateCertificate(
  payload: CertificatePayload,
  privateKey: KeyObject
): SignedGateCertificate {
  if (
    !validPayload(payload) ||
    privateKey.type !== "private" ||
    privateKey.asymmetricKeyType !== "ed25519"
  ) {
    throw new Error("CERTIFICATE_SIGNING_DENIED");
  }

  const bytes = signingBytes(payload);

  return {
    payload: { ...payload },
    payloadSha256:
      digestRefSha256(bytes).value,
    signature:
      signExactBytes("Ed25519", bytes, privateKey).toString("base64url")
  };
}

export function verifyGateCertificate(
  certificate: SignedGateCertificate,
  publicKey: KeyObject,
  expected: {
    subjectId: string;
    onboardingId: string;
    issuerKeyId: string;
    gate: GateNumber;
    previousPayloadSha256: string | null;
  }
): boolean {
  try {
    if (
      !certificate ||
      !validPayload(certificate.payload) ||
      publicKey.type !== "public" ||
      publicKey.asymmetricKeyType !== "ed25519"
    ) return false;

    const p = certificate.payload;

    if (
      p.subjectId !== expected.subjectId ||
      p.onboardingId !== expected.onboardingId ||
      p.issuerKeyId !== expected.issuerKeyId ||
      p.gate !== expected.gate ||
      p.previousPayloadSha256 !==
        expected.previousPayloadSha256
    ) return false;

    if (
      typeof certificate.signature !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(
        certificate.signature
      )
    ) return false;

    const bytes = signingBytes(p);

    const digest = digestRefSha256(bytes).value;

    if (digest !== certificate.payloadSha256)
      return false;

    const signature = Buffer.from(
      certificate.signature,
      "base64url"
    );

    if (
      signature.length !== 64 ||
      signature.toString("base64url") !==
        certificate.signature
    ) return false;

    return verifyExactBytes("Ed25519", bytes, signature, publicKey);

  } catch {
    return false;
  }
}
