import "server-only";
import { KeyObject } from "node:crypto";
import {
  digestSha256,
  verifyExactBytes,
  type SignatureAlgorithm
} from "./hbce-crypto-provider";
import { cclSigningBytes } from "./hbce-ccl-signing-input";

// Internal primitive boundary, not a CCL wire schema.
// The caller must authenticate trust and resolve the approved
// profile and signer bindings before invoking this verifier.
// Success means cryptographic verification only.

export type RequiredSignature = Readonly<{
  keyId: string;
  algorithm: SignatureAlgorithm;
  publicKey: KeyObject;
  spkiSha256: string;
}>;

export type ProvidedSignature = Readonly<{
  keyId: string;
  algorithm: SignatureAlgorithm;
  signature: Buffer;
}>;

export function fingerprintPublicKey(
  algorithm: SignatureAlgorithm,
  key: KeyObject
): string {
  const keyType =
    algorithm === "Ed25519" ? "ed25519" :
    algorithm === "ML-DSA-65" ? "ml-dsa-65" :
    null;

  if (
    !keyType ||
    !(key instanceof KeyObject) ||
    key.type !== "public" ||
    key.asymmetricKeyType !== keyType
  ) {
    throw new Error("HBCE_PUBLIC_KEY_DENIED");
  }

  return digestSha256(key.export({
    type: "spki",
    format: "der"
  }));
}

export function verifyCclSignatureComponents(
  payloadBytes: Buffer,
  required: readonly RequiredSignature[],
  provided: readonly ProvidedSignature[]
): boolean {
  try {
    if (
      !Array.isArray(required) ||
      !Array.isArray(provided) ||
      required.length < 1 ||
      required.length > 8 ||
      provided.length !== required.length
    ) return false;

    const bytes = cclSigningBytes(payloadBytes);
    const keyIds = new Set<string>();
    const pins = new Set<string>();

    for (let i=0; i<required.length; i++) {
      const expected = required[i];
      const actual = provided[i];

      if (!expected || !actual) return false;

      if (
        typeof expected.keyId !== "string" ||
        !/^[A-Za-z0-9._:-]{1,160}$/.test(expected.keyId) ||
        keyIds.has(expected.keyId) ||
        pins.has(expected.spkiSha256) ||
        !/^[0-9a-f]{64}$/.test(expected.spkiSha256) ||
        actual.keyId !== expected.keyId ||
        actual.algorithm !== expected.algorithm
      ) return false;

      if (
        fingerprintPublicKey(
          expected.algorithm,
          expected.publicKey
        ) !== expected.spkiSha256
      ) return false;

      if (!verifyExactBytes(
        expected.algorithm,
        bytes,
        actual.signature,
        expected.publicKey
      )) return false;

      keyIds.add(expected.keyId);
      pins.add(expected.spkiSha256);
    }

    return true;
  } catch {
    return false;
  }
}
