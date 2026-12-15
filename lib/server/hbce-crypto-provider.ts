import "server-only";
import * as crypto from "node:crypto";

// Primitive adapter only. No issuance, trust decision, CCL envelope, or key custody.
// Algorithms are chosen by server-side policy, never negotiated by untrusted data.
export type SignatureAlgorithm = "Ed25519" | "ML-DSA-65";
function signatureProfile(algorithm: SignatureAlgorithm) {
  switch (algorithm) {
    case "Ed25519": return { keyType: "ed25519", size: 64 } as const;
    case "ML-DSA-65": return { keyType: "ml-dsa-65", size: 3309 } as const;
    default: throw new Error("HBCE_SIGNATURE_PROFILE_DENIED");
  }
}
function assertKey(key: crypto.KeyObject, type: "public" | "private", keyType: string) {
  if (!(key instanceof crypto.KeyObject) || key.type !== type || key.asymmetricKeyType !== keyType) {
    throw new Error("HBCE_CRYPTO_KEY_DENIED");
  }
}
function assertBytes(bytes: Buffer) {
  if (!Buffer.isBuffer(bytes)) throw new Error("HBCE_CRYPTO_BYTES_REQUIRED");
}
export function digestSha256(bytes: Buffer): string {
  assertBytes(bytes);
  return crypto.createHash("sha256").update(bytes).digest("hex");
}
export function signExactBytes(algorithm: SignatureAlgorithm, bytes: Buffer, key: crypto.KeyObject): Buffer {
  assertBytes(bytes);
  const profile = signatureProfile(algorithm);
  assertKey(key, "private", profile.keyType);
  const signature = crypto.sign(null, bytes, key);
  if (signature.length !== profile.size) throw new Error("HBCE_SIGNATURE_SIZE_DENIED");
  return signature;
}
export function verifyExactBytes(algorithm: SignatureAlgorithm, bytes: Buffer, signature: Buffer, key: crypto.KeyObject): boolean {
  try {
    assertBytes(bytes);
    assertBytes(signature);
    const profile = signatureProfile(algorithm);
    assertKey(key, "public", profile.keyType);
    return signature.length === profile.size && crypto.verify(null, bytes, key, signature);
  } catch { return false; }
}
// Raw KEM primitives: require authenticated recipient keys and a protocol/KDF/AEAD
// in the caller. A shared secret is not an envelope and must not be persisted/logged.
export function encapsulateKem768(key: crypto.KeyObject): { ciphertext: Buffer; sharedKey: Buffer } {
  assertKey(key, "public", "ml-kem-768");
  if (typeof crypto.encapsulate !== "function") throw new Error("HBCE_KEM_UNAVAILABLE");
  const result = crypto.encapsulate(key);
  if (result.ciphertext.length !== 1088 || result.sharedKey.length !== 32) {
    result.sharedKey.fill(0);
    throw new Error("HBCE_KEM_SIZE_DENIED");
  }
  return result;
}
export function decapsulateKem768(key: crypto.KeyObject, ciphertext: Buffer): Buffer {
  assertKey(key, "private", "ml-kem-768");
  assertBytes(ciphertext);
  if (ciphertext.length !== 1088) throw new Error("HBCE_KEM_SIZE_DENIED");
  if (typeof crypto.decapsulate !== "function") throw new Error("HBCE_KEM_UNAVAILABLE");
  const sharedKey = crypto.decapsulate(key, ciphertext);
  if (sharedKey.length !== 32) {
    sharedKey.fill(0);
    throw new Error("HBCE_KEM_SIZE_DENIED");
  }
  return sharedKey;
}
