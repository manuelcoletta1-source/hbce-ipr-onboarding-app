import "server-only";
import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";
import type {ContactBinding} from "./ipr-contact-crypto";

// Candidate object custody. Scope and KEK must be resolved by trusted callers.
// This is not a storage service, key registry, CCL record or release grant.
export const CONTACT_OBJECT_PROFILE="HBCE-CONTACT-OBJECT-AES256-GCM-v2-CANDIDATE" as const;
export type ContactObjectBinding=Readonly<ContactBinding & {scopeId:string;objectId:string}>;
export type ContactObjectKek=Readonly<{scopeId:string;keyId:string;key:Buffer}>;
export type ContactObjectEvidence=Readonly<{profile:typeof CONTACT_OBJECT_PROFILE;objectId:string;bindingSha256:string;ciphertextSha256:string}>;
export type ContactObjectPrivate=Readonly<{payload:string;wrappedDek:string}>;
const id=(s:string)=>typeof s==="string"&&/^[A-Za-z0-9._:-]{1,160}$/.test(s);
const hex=(s:string)=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const digest=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
// Closed string-only records, sorted keys. No generic JSON/JCS parser claim.
function canonical(fields:Record<string,string>):string {
  return JSON.stringify(Object.fromEntries(Object.keys(fields).sort().map(k=>[k,fields[k]])));
}
function bindingBytes(b:ContactObjectBinding):string {
  if(![b.scopeId,b.objectId,b.contactRecordId,b.subjectId,b.onboardingId,b.sessionId,b.eventId].every(id)||
    !["EMAIL","PHONE"].includes(b.channel)||!hex(b.verificationEvidenceSha256)||
    new Date(b.verifiedAt).toISOString()!==b.verifiedAt)throw Error("OBJECT_BINDING_INVALID");
  return canonical({profile:CONTACT_OBJECT_PROFILE,scopeId:b.scopeId,objectId:b.objectId,contactRecordId:b.contactRecordId,
    subjectId:b.subjectId,onboardingId:b.onboardingId,sessionId:b.sessionId,eventId:b.eventId,channel:b.channel,
    verificationEvidenceSha256:b.verificationEvidenceSha256,verifiedAt:b.verifiedAt});
}
function checkKek(b:ContactObjectBinding,k:ContactObjectKek):void {
  if(k.scopeId!==b.scopeId||!id(k.keyId)||!Buffer.isBuffer(k.key)||k.key.length!==32)throw Error("OBJECT_KEK_INVALID");
}
function contactValid(s:string,channel:ContactBinding["channel"]):boolean {
  return typeof s==="string"&&s.length>0&&s.length<=254&&s===s.trim()&&!/[\u0000-\u001f\u007f]/.test(s)&&
    (channel==="EMAIL"?s===s.toLowerCase()&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s):channel==="PHONE"&&/^\+[1-9]\d{7,14}$/.test(s));
}
function encode(data:Buffer,key:Buffer,aad:string):string {
  const nonce=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,nonce,{authTagLength:16});
  cipher.setAAD(Buffer.from(aad,"utf8"));
  const ct=Buffer.concat([cipher.update(data),cipher.final()]);
  return canonical({nonce:nonce.toString("base64url"),tag:cipher.getAuthTag().toString("base64url"),ciphertext:ct.toString("base64url")});
}
function b64(v:unknown,min:number,max:number):Buffer {
  if(typeof v!=="string"||v.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(v))throw Error("OBJECT_ENCODING_INVALID");
  const b=Buffer.from(v,"base64url");
  if(b.length<min||b.length>max||b.toString("base64url")!==v)throw Error("OBJECT_ENCODING_INVALID");return b;
}
function decode(raw:string,key:Buffer,aad:string,min:number,max:number):Buffer {
  if(typeof raw!=="string"||raw.length>8192)throw Error("OBJECT_ENVELOPE_INVALID");
  const p:unknown=JSON.parse(raw);
  if(!p||typeof p!=="object"||Array.isArray(p))throw Error("OBJECT_ENVELOPE_INVALID");
  const r=p as Record<string,unknown>;
  const nonce=b64(r.nonce,12,12),tag=b64(r.tag,16,16),ct=b64(r.ciphertext,min,max);
  if(raw!==canonical({nonce:nonce.toString("base64url"),tag:tag.toString("base64url"),ciphertext:ct.toString("base64url")}))throw Error("OBJECT_ENVELOPE_INVALID");
  const decipher=createDecipheriv("aes-256-gcm",key,nonce,{authTagLength:16});
  decipher.setAAD(Buffer.from(aad,"utf8"));decipher.setAuthTag(tag);
  let first:Buffer|undefined,last:Buffer|undefined;
  try {first=decipher.update(ct);last=decipher.final();return Buffer.concat([first,last]);}
  finally{first?.fill(0);last?.fill(0);}
}
function payloadAad(bindingSha256:string):string {
  return canonical({domain:"HBCE-CONTACT-OBJECT-PAYLOAD-v2",bindingSha256});
}
function wrapAad(b:ContactObjectBinding,e:ContactObjectEvidence,k:ContactObjectKek):string {
  return canonical({domain:"HBCE-CONTACT-OBJECT-DEK-WRAP-v2",scopeId:b.scopeId,objectId:b.objectId,
    bindingSha256:e.bindingSha256,ciphertextSha256:e.ciphertextSha256,keyId:k.keyId});
}
export function sealContactObject(contact:string,binding:ContactObjectBinding,kek:ContactObjectKek):Readonly<{evidence:ContactObjectEvidence;privateMaterial:ContactObjectPrivate}> {
  checkKek(binding,kek);
  if(!contactValid(contact,binding.channel))throw Error("OBJECT_CONTACT_INVALID");
  const bindingSha256=digest(bindingBytes(binding));
  const plaintext=Buffer.from(contact,"utf8"),dek=randomBytes(32);
  try {
    if(dek.equals(kek.key))throw Error("OBJECT_KEY_SEPARATION_FAILED");
    const payload=encode(plaintext,dek,payloadAad(bindingSha256));
    const evidence=Object.freeze({profile:CONTACT_OBJECT_PROFILE,objectId:binding.objectId,bindingSha256,ciphertextSha256:digest(payload)});
    const wrappedDek=encode(dek,kek.key,wrapAad(binding,evidence,kek));
    return Object.freeze({evidence,privateMaterial:Object.freeze({payload,wrappedDek})});
  }finally{plaintext.fill(0);dek.fill(0);}
}
// Returns a boolean only; absence of private material is a hard denial.
export function authenticateContactObject(binding:ContactObjectBinding,evidence:ContactObjectEvidence,material:ContactObjectPrivate|null,kek:ContactObjectKek):boolean {
  let dek:Buffer|undefined,plain:Buffer|undefined;
  try {
    checkKek(binding,kek);
    if(!material||evidence.profile!==CONTACT_OBJECT_PROFILE||evidence.objectId!==binding.objectId||
      evidence.bindingSha256!==digest(bindingBytes(binding))||typeof material.payload!=="string"||material.payload.length>8192||
      !hex(evidence.ciphertextSha256)||digest(material.payload)!==evidence.ciphertextSha256)return false;
    dek=decode(material.wrappedDek,kek.key,wrapAad(binding,evidence,kek),32,32);
    if(dek.equals(kek.key))return false;
    plain=decode(material.payload,dek,payloadAad(evidence.bindingSha256),1,1024);
    return contactValid(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(plain),binding.channel);
  }catch{return false;}finally{dek?.fill(0);plain?.fill(0);}
}
