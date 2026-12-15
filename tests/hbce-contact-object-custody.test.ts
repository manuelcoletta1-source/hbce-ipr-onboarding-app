import {describe,it,expect} from "vitest";
import {randomBytes,createHash} from "node:crypto";
import {sealContactObject,authenticateContactObject,type ContactObjectBinding,type ContactObjectKek} from "../lib/server/hbce-contact-object-custody";
const binding:ContactObjectBinding={scopeId:"SYNTH-SCOPE",objectId:"SYNTH-OBJECT-1",contactRecordId:"contact_SYNTH",subjectId:"subject_SYNTH",onboardingId:"onboarding_SYNTH",sessionId:"session_SYNTH",eventId:"event_SYNTH",channel:"EMAIL",verificationEvidenceSha256:"a".repeat(64),verifiedAt:"2026-12-15T19:00:00.000Z"};
const email="pilot@example.invalid";
function fixture(){const kek:ContactObjectKek={scopeId:binding.scopeId,keyId:"SYNTH-KEK",key:randomBytes(32)};return {kek,...sealContactObject(email,binding,kek)};}
function mutate(s:string):string {const r=JSON.parse(s);const b=Buffer.from(r.tag,"base64url");b[0]=(b[0]??0)^1;r.tag=b.toString("base64url");return JSON.stringify(r);}
describe("P7-O1 per-object contact custody candidate",()=>{
  it("authenticates genuine sealed custody",()=>{const f=fixture();expect(authenticateContactObject(binding,f.evidence,f.privateMaterial,f.kek)).toBe(true);});
  it("does not return clear contact or clear keys",()=>{const f=fixture();expect(JSON.stringify({evidence:f.evidence,privateMaterial:f.privateMaterial})).not.toContain(email);expect(Object.keys(f.evidence).sort()).toEqual(["bindingSha256","ciphertextSha256","objectId","profile"]);});
  it("generates distinct randomized packages",()=>{const f=fixture(),g=sealContactObject(email,binding,f.kek);expect(g.privateMaterial.payload).not.toBe(f.privateMaterial.payload);expect(g.privateMaterial.wrappedDek).not.toBe(f.privateMaterial.wrappedDek);});
  it("fails closed without one private object while preserving another",()=>{const f=fixture();const b={...binding,objectId:"SYNTH-OBJECT-2",channel:"PHONE" as const};const g=sealContactObject("+39000000000",b,f.kek);expect(authenticateContactObject(binding,f.evidence,null,f.kek)).toBe(false);expect(authenticateContactObject(b,g.evidence,g.privateMaterial,f.kek)).toBe(true);});
  it("denies cross-object wrapped DEK substitution",()=>{const f=fixture(),b={...binding,objectId:"SYNTH-OBJECT-2"},g=sealContactObject(email,b,f.kek);expect(authenticateContactObject(binding,f.evidence,{...f.privateMaterial,wrappedDek:g.privateMaterial.wrappedDek},f.kek)).toBe(false);});
  it("denies cross-subject binding",()=>{const f=fixture();expect(authenticateContactObject({...binding,subjectId:"OTHER"},f.evidence,f.privateMaterial,f.kek)).toBe(false);});
  it("denies cross-scope binding",()=>{const f=fixture();expect(authenticateContactObject({...binding,scopeId:"OTHER"},f.evidence,f.privateMaterial,{...f.kek,scopeId:"OTHER"})).toBe(false);});
  it("denies incorrect KEK bytes",()=>{const f=fixture();expect(authenticateContactObject(binding,f.evidence,f.privateMaterial,{...f.kek,key:randomBytes(32)})).toBe(false);});
  it("denies incorrect KEK identity",()=>{const f=fixture();expect(authenticateContactObject(binding,f.evidence,f.privateMaterial,{...f.kek,keyId:"OTHER"})).toBe(false);});
  it("denies changed wrapped key tag",()=>{const f=fixture();expect(authenticateContactObject(binding,f.evidence,{...f.privateMaterial,wrappedDek:mutate(f.privateMaterial.wrappedDek)},f.kek)).toBe(false);});
  it("denies changed ciphertext tag even with recomputed public digest",()=>{const f=fixture();const payload=mutate(f.privateMaterial.payload);const evidence={...f.evidence,ciphertextSha256:createHash("sha256").update(payload).digest("hex")};expect(authenticateContactObject(binding,evidence,{...f.privateMaterial,payload},f.kek)).toBe(false);});
  it("denies invalid contact before sealing",()=>{const f=fixture();expect(()=>sealContactObject("invalid",binding,f.kek)).toThrow("OBJECT_CONTACT_INVALID");});
  it("denies a KEK from another scope before sealing",()=>{const f=fixture();expect(()=>sealContactObject(email,binding,{...f.kek,scopeId:"OTHER"})).toThrow("OBJECT_KEK_INVALID");});
});
