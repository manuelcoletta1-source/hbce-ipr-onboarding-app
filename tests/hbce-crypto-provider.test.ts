import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import * as crypto from "node:crypto";
import { digestSha256, signExactBytes, verifyExactBytes, encapsulateKem768, decapsulateKem768, type SignatureAlgorithm } from "../lib/server/hbce-crypto-provider";
import { CERTIFICATE_PROFILE, signGateCertificate, verifyGateCertificate, type CertificatePayload } from "../lib/server/ipr-6gate-certificate-crypto";
import { stableStringify } from "../lib/ipr-certificate-chain";

const bytes = Buffer.from("HBCE synthetic crypto fixture v1\n", "utf8");
const altered = Buffer.from("HBCE altered crypto fixture v1\n", "utf8");
const ed = crypto.generateKeyPairSync("ed25519");

describe("A123-P6-D primitive adapter", () => {
  it("hashes exact bytes", () => {
    expect(digestSha256(Buffer.from("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(digestSha256(bytes)).not.toBe(digestSha256(altered));
  });
  it("preserves native Ed25519 bytes", () => {
    const signature = signExactBytes("Ed25519", bytes, ed.privateKey);
    expect(signature.equals(crypto.sign(null, bytes, ed.privateKey))).toBe(true);
    expect(verifyExactBytes("Ed25519", bytes, signature, ed.publicKey)).toBe(true);
    expect(verifyExactBytes("Ed25519", altered, signature, ed.publicKey)).toBe(false);
    expect(verifyExactBytes("Ed25519", bytes, signature.subarray(0,63), ed.publicKey)).toBe(false);
  });
  it("denies unknown profiles and wrong key usage", () => {
    expect(() => signExactBytes("unknown" as SignatureAlgorithm, bytes, ed.privateKey)).toThrow();
    expect(() => signExactBytes("Ed25519", bytes, ed.publicKey)).toThrow();
    expect(() => signExactBytes("ML-DSA-65", bytes, ed.privateKey)).toThrow();
    expect(verifyExactBytes("ML-DSA-65", bytes, Buffer.alloc(3309), ed.publicKey)).toBe(false);
    expect(() => encapsulateKem768(ed.publicKey)).toThrow();
    expect(() => decapsulateKem768(ed.privateKey, Buffer.alloc(1088))).toThrow();
  });
  it("keeps V4 certificate wire compatibility", () => {
    const payload: CertificatePayload = { protocol:CERTIFICATE_PROFILE, certificateId:"SYNTHETIC-CERT", issuerKeyId:"SYNTHETIC-ISSUER", subjectId:"SYNTHETIC-SUBJECT", onboardingId:"SYNTHETIC-ONBOARDING", gate:1, issuedAt:"2026-01-01T00:00:00.000Z", evidenceSha256:"a".repeat(64), previousPayloadSha256:null };
    const originalBytes = Buffer.from("HBCE-IPR-CERTIFICATE-v4\n"+stableStringify(payload),"utf8");
    const certificate = signGateCertificate(payload,ed.privateKey);
    expect(certificate.payloadSha256).toBe(crypto.createHash("sha256").update(originalBytes).digest("hex"));
    expect(certificate.signature).toBe(crypto.sign(null,originalBytes,ed.privateKey).toString("base64url"));
    expect(verifyGateCertificate(certificate,ed.publicKey,{subjectId:payload.subjectId,onboardingId:payload.onboardingId,issuerKeyId:payload.issuerKeyId,gate:1,previousPayloadSha256:null})).toBe(true);
  });
  it("performs real ML-DSA-65 signing and rejects tampering", () => {
    const keys = crypto.generateKeyPairSync("ml-dsa-65");
    const foreign = crypto.generateKeyPairSync("ml-dsa-65");
    const signature = signExactBytes("ML-DSA-65", bytes, keys.privateKey);
    expect(signature.length).toBe(3309);
    expect(crypto.verify(null,bytes,keys.publicKey,signature)).toBe(true);
    expect(verifyExactBytes("ML-DSA-65",bytes,signature,keys.publicKey)).toBe(true);
    expect(verifyExactBytes("ML-DSA-65",altered,signature,keys.publicKey)).toBe(false);
    expect(verifyExactBytes("ML-DSA-65",bytes,signature,foreign.publicKey)).toBe(false);
    const corrupted=Buffer.from(signature); corrupted.writeUInt8(corrupted.readUInt8(0) ^ 1, 0);
    expect(verifyExactBytes("ML-DSA-65",bytes,corrupted,keys.publicKey)).toBe(false);
    expect(verifyExactBytes("Ed25519",bytes,signature,keys.publicKey)).toBe(false);
  });
  it("performs real ML-KEM-768 with implicit rejection and wrong-key isolation", () => {
    const keys = crypto.generateKeyPairSync("ml-kem-768");
    const foreign = crypto.generateKeyPairSync("ml-kem-768");
    const {ciphertext,sharedKey}=encapsulateKem768(keys.publicKey);
    const recovered=decapsulateKem768(keys.privateKey,ciphertext);
    const changed=Buffer.from(ciphertext); changed.writeUInt8(changed.readUInt8(0) ^ 1, 0);
    const tampered=decapsulateKem768(keys.privateKey,changed);
    const wrong=decapsulateKem768(foreign.privateKey,ciphertext);
    try {
      expect(ciphertext.length).toBe(1088);
      expect(sharedKey.length).toBe(32);
      expect(crypto.timingSafeEqual(sharedKey,recovered)).toBe(true);
      expect(crypto.timingSafeEqual(sharedKey,tampered)).toBe(false);
      expect(crypto.timingSafeEqual(sharedKey,wrong)).toBe(false);
      expect(()=>decapsulateKem768(keys.privateKey,ciphertext.subarray(1))).toThrow();
      expect(()=>encapsulateKem768(keys.privateKey)).toThrow();
    } finally { for (const secret of [sharedKey,recovered,tampered,wrong]) secret.fill(0); }
  });
});
