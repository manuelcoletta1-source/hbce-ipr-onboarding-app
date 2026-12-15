import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));

import {generateKeyPairSync,createHash} from "node:crypto";
import {
  fingerprintPublicKey,
  verifyCclSignatureComponents
} from "../lib/server/hbce-ccl-signature-verifier";

import {signExactBytes}
  from "../lib/server/hbce-crypto-provider";

import {cclSigningBytes}
  from "../lib/server/hbce-ccl-signing-input";

const classical=generateKeyPairSync("ed25519");
const pqc=generateKeyPairSync("ml-dsa-65");

const payload=Buffer.from('{"fixture":"synthetic"}',"utf8");
const bytes=cclSigningBytes(payload);

const a={
  keyId:"LAB-CLASSICAL",
  algorithm:"Ed25519" as const,
  publicKey:classical.publicKey,
  spkiSha256:fingerprintPublicKey("Ed25519",classical.publicKey)
};

const b={
  keyId:"LAB-PQC",
  algorithm:"ML-DSA-65" as const,
  publicKey:pqc.publicKey,
  spkiSha256:fingerprintPublicKey("ML-DSA-65",pqc.publicKey)
};

const sa={
  keyId:a.keyId,
  algorithm:a.algorithm,
  signature:signExactBytes(a.algorithm,bytes,classical.privateKey)
};

const sb={
  keyId:b.keyId,
  algorithm:b.algorithm,
  signature:signExactBytes(b.algorithm,bytes,pqc.privateKey)
};

describe("HBCE CCL cryptographic components",()=>{
  it("preserves the historical SPKI fingerprint",()=>{
    expect(a.spkiSha256).toBe(
      createHash("sha256").update(classical.publicKey.export({
        type:"spki",format:"der"
      })).digest("hex")
    );
  });

  it("verifies all required synthetic components",()=>{
    expect(verifyCclSignatureComponents(
      payload,[a,b],[sa,sb]
    )).toBe(true);
  });

  it("verifies a PQC component",()=>{
    expect(verifyCclSignatureComponents(
      payload,[b],[sb]
    )).toBe(true);
  });

  it("denies missing signatures",()=>{
    expect(verifyCclSignatureComponents(
      payload,[a,b],[sa]
    )).toBe(false);
  });

  it("denies incorrect order",()=>{
    expect(verifyCclSignatureComponents(
      payload,[a,b],[sb,sa]
    )).toBe(false);
  });

  it("denies an incorrect trust pin",()=>{
    expect(verifyCclSignatureComponents(
      payload,[{...b,spkiSha256:"0".repeat(64)}],[sb]
    )).toBe(false);
  });

  it("denies a modified payload",()=>{
    expect(verifyCclSignatureComponents(
      Buffer.from('{"fixture":"modified"}'),[a,b],[sa,sb]
    )).toBe(false);
  });

  it("denies an algorithm mismatch",()=>{
    expect(verifyCclSignatureComponents(
      payload,[b],[{...sb,algorithm:"Ed25519"}]
    )).toBe(false);
  });

  it("denies a foreign public key",()=>{
    const foreign=generateKeyPairSync("ml-dsa-65");
    expect(verifyCclSignatureComponents(
      payload,[{...b,publicKey:foreign.publicKey}],[sb]
    )).toBe(false);
  });

  it("denies duplicate signer requirements",()=>{
    expect(verifyCclSignatureComponents(
      payload,[b,b],[sb,sb]
    )).toBe(false);
  });

  it("denies private keys in the verification boundary",()=>{
    expect(()=>fingerprintPublicKey(
      "ML-DSA-65",pqc.privateKey
    )).toThrow();
  });

  it("denies noncanonical signing input",()=>{
    expect(verifyCclSignatureComponents(
      Buffer.from('{"fixture": "synthetic"}'),[b],[sb]
    )).toBe(false);
  });
});
