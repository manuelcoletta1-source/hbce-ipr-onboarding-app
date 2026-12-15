import "server-only";
import { digestSha256 } from "./hbce-crypto-provider";

// CCL-EVIDENCE-1.1 byte adapter only. No schema/trust/authority validation,
// issuance, timestamp proof, or ledger commit is performed here.
export type Sha256DigestRef = Readonly<{algorithm: "SHA-256"; value: string}>;
export function digestRefSha256(bytes: Buffer): Sha256DigestRef {
  return Object.freeze({algorithm: "SHA-256", value: digestSha256(bytes)});
}
const MAX_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
function quote(s: string): string {
  // I-JSON prohibits unpaired UTF-16 surrogates.
  for (let i=0; i<s.length; i++) {
    const c=s.charCodeAt(i);
    if (c>=0xd800 && c<=0xdbff) {
      const next=s.charCodeAt(++i);
      if (!(next>=0xdc00 && next<=0xdfff)) throw new Error("CCL_UNICODE_INVALID");
    } else if (c>=0xdc00 && c<=0xdfff) throw new Error("CCL_UNICODE_INVALID");
  }
  return JSON.stringify(s);
}
// Only invoked on JSON.parse output. Never on caller-controlled JS objects.
function canonical(value: unknown, depth: number): string {
  if (depth>MAX_DEPTH) throw new Error("CCL_DEPTH_DENIED");
  if (value===null) return "null";
  if (typeof value==="boolean") return value?"true":"false";
  if (typeof value==="string") return quote(value);
  if (typeof value==="number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "["+value.map(v=>canonical(v,depth+1)).join(",")+"]";
  if (typeof value==="object" && value!==null) {
    const object=value as Record<string,unknown>;
    return "{"+Object.keys(object).sort().map(k=>quote(k)+":"+canonical(object[k],depth+1)).join(",")+"}";
  }
  throw new Error("CCL_JSON_INVALID");
}
// Input must already be canonical UTF-8 JCS payload bytes. Exact reserialization
// rejects duplicate keys, alternate escapes, BOM, whitespace and noncanonical numbers.
// This does NOT establish that the object conforms to the CCL payload schema.
export function cclSigningBytes(payloadBytes: Buffer): Buffer {
  if (!Buffer.isBuffer(payloadBytes) || payloadBytes.length===0 || payloadBytes.length>MAX_BYTES) throw new Error("CCL_BYTES_DENIED");
  const parsed: unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(payloadBytes));
  if (!parsed || typeof parsed!=="object" || Array.isArray(parsed)) throw new Error("CCL_PAYLOAD_OBJECT_REQUIRED");
  const encoded=Buffer.from(canonical(parsed,0),"utf8");
  if (!encoded.equals(payloadBytes)) throw new Error("CCL_NON_CANONICAL");
  return Buffer.concat([Buffer.from("HBCE-CCL-EVIDENCE-1.1\0","utf8"),encoded]);
}
