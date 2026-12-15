import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {sealVerifiedContact,CONTACT_CRYPTO_PROFILE} from "../lib/server/ipr-contact-crypto";
import {createOnboardingSessionEventPayloadSha256,createOnboardingSessionEventHash} from "../lib/server/onboarding-session-event-crypto";
import {verifyContactEvidenceRows,readPilotContactEvidence} from "../lib/server/hbce-contact-evidence-reader";
import type {OnboardingSessionAuthority} from "../lib/server/onboarding-session-authority";

const authority:OnboardingSessionAuthority={subjectId:"subject_SYNTHETIC",onboardingId:"onboarding_SYNTHETIC",sessionId:"session_TARGET",issuedState:"CONTACT_VERIFIED"};
const at="2026-12-15T17:10:00.000Z";
const source="session_SOURCE";
async function row(channel:"EMAIL"|"PHONE",previous="c".repeat(64)){
  const email=channel==="EMAIL",eventId="event_"+channel,contactId="contact_"+eventId;
  const evidence=(email?"a":"b").repeat(64);
  const eventType=email?"EMAIL_VERIFIED":"PHONE_VERIFIED";
  const envelope=sealVerifiedContact(email?"synthetic@example.test":"+39000000000",{
    contactRecordId:contactId,subjectId:authority.subjectId,onboardingId:authority.onboardingId,
    sessionId:source,eventId,channel,verificationEvidenceSha256:evidence,verifiedAt:at
  });
  const payload=await createOnboardingSessionEventPayloadSha256({eventId,sessionId:source,eventType,occurredAt:at,payload:{
    kind:email?"HBCE_EMAIL_VERIFIED_V1":"HBCE_PHONE_VERIFIED_V1",channel:email?"EMAIL_OTP":"SMS_OTP",
    verificationEvidenceSha256:evidence,contactRecordId:contactId,contactEnvelopeSha256:envelope.envelopeSha256}});
  const seq=email?1:2;
  return {channel,session_id:source,source_session_id:source,target_session_id:authority.sessionId,
    event_id:eventId,contact_record_id:contactId,key_id:envelope.keyId,crypto_profile:CONTACT_CRYPTO_PROFILE,
    subject_id:authority.subjectId,onboarding_id:authority.onboardingId,verification_evidence_sha256:evidence,
    encrypted_envelope:envelope.encryptedEnvelope,envelope_sha256:envelope.envelopeSha256,
    verified_at:at,occurred_at:at,rotation_at:"2026-12-15T17:11:00.000Z",event_type:eventType,event_seq:String(seq),
    event_payload_sha256:payload,event_hash:await createOnboardingSessionEventHash({eventSeq:seq,previousEventHash:previous,eventPayloadSha256:payload}),
    previous_event_hash:previous,predecessor_hash:previous};
}
async function fixture(){const email=await row("EMAIL");return [email,await row("PHONE",email.event_hash)];}
beforeEach(()=>{
  vi.stubEnv("HBCE_CONTACT_CUSTODY_KEY","1".repeat(64));
  vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY","2".repeat(64));
  vi.stubEnv("HBCE_CONTACT_CUSTODY_KEY_ID","LAB-CUSTODY");
  vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY_ID","LAB-LOOKUP");
});
afterEach(()=>vi.unstubAllEnvs());
describe("P7-F contact integrity observation",()=>{
  it("reconstructs both factor event digests from sealed evidence",async()=>{
    expect(await verifyContactEvidenceRows(authority,await fixture())).toBe(true);
  });
  it("rejects missing evidence",async()=>{
    expect(await verifyContactEvidenceRows(authority,[await row("EMAIL")])).toBe(false);
  });
  it("rejects duplicated channel",async()=>{
    expect(await verifyContactEvidenceRows(authority,[await row("EMAIL"),await row("EMAIL")])).toBe(false);
  });
  it.each([
    ["subject_id","foreign"],["target_session_id","foreign"],["source_session_id","foreign"],
    ["encrypted_envelope","{}"],["verification_evidence_sha256","d".repeat(64)],
    ["event_hash","d".repeat(64)],["predecessor_hash","d".repeat(64)],
    ["rotation_at","2026-12-15T17:09:00.000Z"]
  ] as const)("rejects altered %s",async(key,value)=>{
    const [email,phone]=await fixture();
    if(!email||!phone)throw new Error("fixture incomplete");
    expect(await verifyContactEvidenceRows(authority,[{...email,[key]:value},phone])).toBe(false);
  });
  it("denies unapproved real pilot before database access",async()=>{
    vi.stubEnv("HBCE_CLIENT_UAT","contacts-only");
    expect(await readPilotContactEvidence(authority)).toBe(false);
  });
});
