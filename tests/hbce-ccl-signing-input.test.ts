import {describe, expect, it, vi} from "vitest";
vi.mock("server-only",()=>({}));
import {generateKeyPairSync, createHash} from "node:crypto";
import {cclSigningBytes, digestRefSha256} from "../lib/server/hbce-ccl-signing-input";
import {signExactBytes, verifyExactBytes} from "../lib/server/hbce-crypto-provider";
import {GET, POST} from "../app/api/opc/proof/route";
const payload = Buffer.from('{"10":1,"2":2,"a":[true,null,"€"]}',"utf8");
describe("A123-P6-E CCL byte adapter",()=>{
  it("preserves canonical payload and exact domain separator",()=>{
    expect(cclSigningBytes(payload)).toEqual(Buffer.concat([Buffer.from("HBCE-CCL-EVIDENCE-1.1\0"),payload]));
  });
  it("binds exact source bytes without normalization",()=>{
    expect(digestRefSha256(payload)).toEqual({algorithm:"SHA-256",value:createHash("sha256").update(payload).digest("hex")});
    expect(digestRefSha256(Buffer.concat([payload,Buffer.from("\n")])).value).not.toBe(digestRefSha256(payload).value);
  });
  it.each(['{"a":1,"a":1}','{"a": 1}','{"2":2,"10":1}','{"a":1.0}','{"a":1e400}','{"a":"\\ud800"}','[]','\ufeff{}','{"a":"\\u0061"}'])("denies noncanonical input %s",(source)=>{
    expect(()=>cclSigningBytes(Buffer.from(source))).toThrow();
  });
  it("denies invalid UTF-8",()=>expect(()=>cclSigningBytes(Buffer.from([0xff]))).toThrow());
  it("denies oversized input",()=>expect(()=>cclSigningBytes(Buffer.alloc(1024*1024+1))).toThrow());
  it("denies excessive nesting",()=>expect(()=>cclSigningBytes(Buffer.from('{"a":'+"[".repeat(65)+"0"+"]".repeat(65)+"}"))).toThrow());
  it("uses Ed25519 only over domain-separated exact bytes",()=>{
    const k=generateKeyPairSync("ed25519");
    const bytes=cclSigningBytes(payload);
    const sig=signExactBytes("Ed25519",bytes,k.privateKey);
    expect(verifyExactBytes("Ed25519",bytes,sig,k.publicKey)).toBe(true);
    expect(verifyExactBytes("Ed25519",payload,sig,k.publicKey)).toBe(false);
  });
  it("uses ML-DSA-65 without falling back to classical signatures",()=>{
    const k=generateKeyPairSync("ml-dsa-65");
    const bytes=cclSigningBytes(payload);
    const sig=signExactBytes("ML-DSA-65",bytes,k.privateKey);
    expect(verifyExactBytes("ML-DSA-65",bytes,sig,k.publicKey)).toBe(true);
    expect(verifyExactBytes("ML-DSA-65",payload,sig,k.publicKey)).toBe(false);
    expect(verifyExactBytes("Ed25519",bytes,sig,k.publicKey)).toBe(false);
  });
  it("denies OPC read and write rather than returning demo proof",async()=>{
    for (const response of [await GET(),await POST()]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const body=await response.json();
      expect(body.ok).toBe(false);
      expect(body.data).toBeNull();
      expect(body.error.code).toBe("OPC_NOT_ISSUED");
    }
  });
});
