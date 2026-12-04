import {
  createHash,
  sign,
  verify,
  type KeyObject
} from "node:crypto";

import {
  IOSPACE_PROTOCOL,
  IOSPACE_POLICY,
  MATRIX_SIX_FRAMEWORKS,
  type IprIospacePayload,
  type SignedIprIospaceHandoff
} from "./ipr-iospace-contract";

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,160}$/;
const IPR_PATTERN = /^IPR-[A-Z0-9]{12,80}$/;

const PAYLOAD_KEYS = [
  "protocol",
  "handoffId",
  "humanIpr",
  "subjectId",
  "onboardingId",
  "certificate05Id",
  "certificate05Sha256",
  "certificate06Id",
  "certificate06Sha256",
  "runtimeIpr",
  "audience",
  "scope",
  "issuedAt",
  "expiresAt",
  "frameworks",
  "legalCertification"
].sort();

function validIso(value: string): boolean {
  if (typeof value !== "string") return false;

  const time = Date.parse(value);

  return Number.isFinite(time) &&
    new Date(time).toISOString() === value;
}

function validPayload(
  p: IprIospacePayload
): boolean {
  if (!p || typeof p !== "object") return false;

  if (
    JSON.stringify(Object.keys(p).sort()) !==
    JSON.stringify(PAYLOAD_KEYS)
  ) return false;

  if (
    p.protocol !== IOSPACE_PROTOCOL ||
    p.runtimeIpr !== IOSPACE_POLICY.runtimeIpr ||
    p.audience !== IOSPACE_POLICY.audience ||
    p.scope !== IOSPACE_POLICY.scope ||
    p.legalCertification !== false
  ) return false;

  if (
    typeof p.humanIpr !== "string" ||
    !IPR_PATTERN.test(p.humanIpr)
  ) return false;

  const ids = [
    p.handoffId,
    p.subjectId,
    p.onboardingId,
    p.certificate05Id,
    p.certificate06Id
  ];

  if (!ids.every(
    value => typeof value === "string" &&
      ID_PATTERN.test(value)
  )) return false;

  if (
    typeof p.certificate05Sha256 !== "string" ||
    typeof p.certificate06Sha256 !== "string" ||
    !HASH_PATTERN.test(p.certificate05Sha256) ||
    !HASH_PATTERN.test(p.certificate06Sha256) ||
    p.certificate05Id === p.certificate06Id ||
    p.certificate05Sha256 === p.certificate06Sha256
  ) return false;

  if (
    !Array.isArray(p.frameworks) ||
    JSON.stringify(p.frameworks) !==
      JSON.stringify(MATRIX_SIX_FRAMEWORKS)
  ) return false;

  if (
    !validIso(p.issuedAt) ||
    !validIso(p.expiresAt)
  ) return false;

  const ttl =
    Date.parse(p.expiresAt) -
    Date.parse(p.issuedAt);

  return ttl > 0 &&
    ttl <= IOSPACE_POLICY.handoffTtlSeconds * 1000;
}

function signingBytes(
  payload: IprIospacePayload,
  issuerKeyId: string
): Buffer {
  const canonical = Object.fromEntries(
    Object.keys(payload)
      .sort()
      .map(key => [
        key,
        payload[key as keyof IprIospacePayload]
      ])
  );

  return Buffer.from(
    IOSPACE_PROTOCOL + "\n" +
    issuerKeyId + "\n" +
    JSON.stringify(canonical),
    "utf8"
  );
}

export function signIospaceHandoff(
  payload: IprIospacePayload,
  issuerKeyId: string,
  privateKey: KeyObject
): SignedIprIospaceHandoff {
  if (
    !validPayload(payload) ||
    !ID_PATTERN.test(issuerKeyId) ||
    privateKey.type !== "private" ||
    privateKey.asymmetricKeyType !== "ed25519"
  ) {
    throw new Error("IOSPACE_SIGNING_DENIED");
  }

  const bytes = signingBytes(
    payload,
    issuerKeyId
  );

  return {
    payload,
    issuerKeyId,
    payloadSha256: createHash("sha256")
      .update(bytes)
      .digest("hex"),
    signature: sign(
      null,
      bytes,
      privateKey
    ).toString("base64url")
  };
}

export function verifyIospaceHandoff(
  input: unknown,
  expectedIssuerKeyId: string,
  publicKey: KeyObject,
  now = new Date()
): boolean {
  try {
    if (!input || typeof input !== "object") {
      return false;
    }

    const h = input as SignedIprIospaceHandoff;

    if (
      Object.keys(h).sort().join(",") !==
      "issuerKeyId,payload,payloadSha256,signature" ||
      !validPayload(h.payload) ||
      !ID_PATTERN.test(expectedIssuerKeyId) ||
      h.issuerKeyId !== expectedIssuerKeyId ||
      publicKey.type !== "public" ||
      publicKey.asymmetricKeyType !== "ed25519"
    ) return false;

    const time = now.getTime();

    if (
      !Number.isFinite(time) ||
      time < Date.parse(h.payload.issuedAt) ||
      time >= Date.parse(h.payload.expiresAt)
    ) return false;

    const bytes = signingBytes(
      h.payload,
      h.issuerKeyId
    );

    const digest = createHash("sha256")
      .update(bytes)
      .digest("hex");

    if (
      digest !== h.payloadSha256 ||
      typeof h.signature !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(h.signature)
    ) return false;

    const signature = Buffer.from(
      h.signature,
      "base64url"
    );

    if (
      signature.length !== 64 ||
      signature.toString("base64url") !== h.signature
    ) return false;

    return verify(
      null,
      bytes,
      publicKey,
      signature
    );

  } catch {
    return false;
  }
}
