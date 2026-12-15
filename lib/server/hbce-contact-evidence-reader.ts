import "server-only";
import {neon} from "@neondatabase/serverless";
import {stableStringify} from "../ipr-certificate-chain";
import {START_NOTICE_VERSION,START_NOTICE_SHA256} from "../onboarding-start-notice";
import {digestRefSha256} from "./hbce-ccl-signing-input";
import {CONTACT_CRYPTO_PROFILE,authenticateSealedContact} from "./ipr-contact-crypto";
import {CONTACT_OBJECT_PROFILE,authenticateContactObject,type ContactObjectBinding} from "./hbce-contact-object-custody";
import {withPilotContactKek} from "./hbce-contact-pilot-kek";
import {evaluateUatEnvironment,isApprovedUatDatabase,isContactPilotApproved} from "../client-uat-boundary";
import type {OnboardingSessionAuthority} from "./onboarding-session-authority";
import {createOnboardingSessionEventPayloadSha256,createOnboardingSessionEventHash,isSha256LowerHex} from "./onboarding-session-event-crypto";

// Read-only local custody authentication and integrity observation.
// Not C01 issuance, OTP provenance, or full historical replay.
type Row = Record<string,unknown>;
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,160}$/.test(v);
function field(r:Row,k:string):string {
  const v=r[k]; if(typeof v!=="string") throw new Error("EVIDENCE_FIELD_INVALID"); return v;
}
function iso(v:string):boolean {
  const t=new Date(v);return Number.isFinite(t.getTime())&&t.toISOString()===v;
}
function canonicalB64(v:unknown,minimum:number,maximum:number):boolean {
  if(typeof v!=="string"||!/^[A-Za-z0-9_-]+$/.test(v))return false;
  const b=Buffer.from(v,"base64url");
  return b.length>=minimum&&b.length<=maximum&&b.toString("base64url")===v;
}

export async function verifyContactEvidenceRows(
  authority:OnboardingSessionAuthority,rows:readonly Row[]
):Promise<boolean>{
  try {
    if(authority.issuedState!=="CONTACT_VERIFIED"||rows.length!==2)return false;
    const channels=new Set<string>(),events=new Set<string>();
    let source:string|undefined,rotation:string|undefined;
    const links=new Map<number,{hash:string;previous:string}>();
    for(const r of rows){
      const channel=field(r,"channel");
      if((channel!=="EMAIL"&&channel!=="PHONE")||channels.has(channel))return false;
      channels.add(channel);
      const email=channel==="EMAIL";
      const eventType=email?"EMAIL_VERIFIED":"PHONE_VERIFIED";
      const sourceId=field(r,"source_session_id");
      const eventId=field(r,"event_id");
      const contactId=field(r,"contact_record_id");
      const keyId=field(r,"key_id");
      if(![sourceId,eventId,contactId,keyId,authority.subjectId,authority.onboardingId,authority.sessionId].every(id)||
         sourceId===authority.sessionId||(source!==undefined&&source!==sourceId)||events.has(eventId)||
         contactId!=="contact_"+eventId||r.session_id!==sourceId||r.target_session_id!==authority.sessionId||
         r.subject_id!==authority.subjectId||r.onboarding_id!==authority.onboardingId||r.event_type!==eventType||
         r.crypto_profile!==CONTACT_CRYPTO_PROFILE)return false;
      source=sourceId;events.add(eventId);
      const verifiedAt=field(r,"verified_at"),occurredAt=field(r,"occurred_at"),rotationAt=field(r,"rotation_at");
      if(![verifiedAt,occurredAt,rotationAt].every(iso)||verifiedAt>occurredAt||occurredAt>rotationAt||
         (rotation!==undefined&&rotation!==rotationAt))return false;
      rotation=rotationAt;
      const evidence=field(r,"verification_evidence_sha256"),envelopeDigest=field(r,"envelope_sha256");
      const payloadDigest=field(r,"event_payload_sha256"),eventHash=field(r,"event_hash"),previous=field(r,"previous_event_hash");
      if(![evidence,envelopeDigest,payloadDigest,eventHash,previous].every(isSha256LowerHex)||previous!==r.predecessor_hash)return false;
      const envelope=field(r,"encrypted_envelope");
      if(Buffer.byteLength(envelope,"utf8")>16384||digestRefSha256(Buffer.from(envelope,"utf8")).value!==envelopeDigest)return false;
      const parsed:unknown=JSON.parse(envelope);
      if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return false;
      const enc=parsed as Row;
      const aad=stableStringify({profile:CONTACT_CRYPTO_PROFILE,keyId,contactRecordId:contactId,
        subjectId:authority.subjectId,onboardingId:authority.onboardingId,sessionId:sourceId,eventId,channel,
        verificationEvidenceSha256:evidence,verifiedAt});
      if(enc.aad!==aad||enc.profile!==CONTACT_CRYPTO_PROFILE||enc.keyId!==keyId||
         !canonicalB64(enc.nonce,12,12)||!canonicalB64(enc.authTag,16,16)||!canonicalB64(enc.ciphertext,1,1024)||
         envelope!==stableStringify({profile:enc.profile,keyId:enc.keyId,aad:enc.aad,nonce:enc.nonce,authTag:enc.authTag,ciphertext:enc.ciphertext}))return false;
      if(!authenticateSealedContact({contactRecordId:contactId,subjectId:authority.subjectId,
        onboardingId:authority.onboardingId,sessionId:sourceId,eventId,channel,
        verificationEvidenceSha256:evidence,verifiedAt},{cryptoProfile:CONTACT_CRYPTO_PROFILE,
        keyId,lookupKeyId:field(r,"lookup_key_id"),lookupDigest:field(r,"lookup_digest"),
        encryptedEnvelope:envelope,envelopeSha256:envelopeDigest}))return false;
      const rebuilt=await createOnboardingSessionEventPayloadSha256({eventId,sessionId:sourceId,eventType,occurredAt,
        payload:{kind:email?"HBCE_EMAIL_VERIFIED_V1":"HBCE_PHONE_VERIFIED_V1",channel:email?"EMAIL_OTP":"SMS_OTP",
          verificationEvidenceSha256:evidence,contactRecordId:contactId,contactEnvelopeSha256:envelopeDigest}});
      const seqText=field(r,"event_seq");
      const seq=Number(seqText);
      if(!Number.isSafeInteger(seq)||seq<1||String(seq)!==seqText||links.has(seq)||rebuilt!==payloadDigest)return false;
      if(await createOnboardingSessionEventHash({eventSeq:seq,previousEventHash:previous,eventPayloadSha256:rebuilt})!==eventHash)return false;
      links.set(seq,{hash:eventHash,previous});
    }
    for(const [seq,link] of links){
      const predecessor=links.get(seq-1);
      if(predecessor&&predecessor.hash!==link.previous)return false;
    }
    return channels.size===2;
  }catch{return false;}
}

export async function verifyPilotObjectRows(
  authority:OnboardingSessionAuthority,rows:readonly Row[]
):Promise<boolean>{
  try {
    if(authority.issuedState!=="CONTACT_VERIFIED"||rows.length!==2)return false;
    const channels=new Set<string>(),events=new Set<string>();
    let source:string|undefined,rotation:string|undefined;
    const links=new Map<number,{hash:string;previous:string}>();
    for(const r of rows){
      const channel=field(r,"channel");
      if((channel!=="EMAIL"&&channel!=="PHONE")||channels.has(channel))return false;
      channels.add(channel);
      const email=channel==="EMAIL";
      const eventType=email?"EMAIL_VERIFIED":"PHONE_VERIFIED";
      const sourceId=field(r,"source_session_id");
      const eventId=field(r,"event_id");
      const contactId=field(r,"contact_record_id");
      const objectId=field(r,"object_id"),scopeId=field(r,"scope_id"),kekId=field(r,"kek_id");
      if(![sourceId,eventId,contactId,objectId,scopeId,kekId,authority.subjectId,authority.onboardingId,authority.sessionId].every(id)||
         sourceId===authority.sessionId||(source!==undefined&&source!==sourceId)||events.has(eventId)||
         contactId!=="contact_"+eventId||r.session_id!==sourceId||r.target_session_id!==authority.sessionId||
         r.subject_id!==authority.subjectId||r.onboarding_id!==authority.onboardingId||r.event_type!==eventType||
         r.profile!==CONTACT_OBJECT_PROFILE||scopeId!==authority.onboardingId||objectId!=="object_"+eventId)return false;
      source=sourceId;events.add(eventId);
      const verifiedAt=field(r,"verified_at"),occurredAt=field(r,"occurred_at"),rotationAt=field(r,"rotation_at");
      if(![verifiedAt,occurredAt,rotationAt].every(iso)||verifiedAt>occurredAt||occurredAt>rotationAt||
         (rotation!==undefined&&rotation!==rotationAt))return false;
      rotation=rotationAt;
      const evidence=field(r,"verification_evidence_sha256"),ciphertextSha256=field(r,"ciphertext_sha256"),bindingSha256=field(r,"binding_sha256");
      const payloadDigest=field(r,"event_payload_sha256"),eventHash=field(r,"event_hash"),previous=field(r,"previous_event_hash");
      if(![evidence,ciphertextSha256,bindingSha256,payloadDigest,eventHash,previous].every(isSha256LowerHex)||previous!==r.predecessor_hash)return false;
      const binding:ContactObjectBinding={scopeId,objectId,contactRecordId:contactId,subjectId:authority.subjectId,
        onboardingId:authority.onboardingId,sessionId:sourceId,eventId,channel,verificationEvidenceSha256:evidence,verifiedAt};
      if(!withPilotContactKek(scopeId,kek=>kek.keyId===kekId&&authenticateContactObject(binding,
        {profile:CONTACT_OBJECT_PROFILE,objectId,bindingSha256,ciphertextSha256},
        {payload:field(r,"payload"),wrappedDek:field(r,"wrapped_dek")},kek)))return false;
      const rebuilt=await createOnboardingSessionEventPayloadSha256({eventId,sessionId:sourceId,eventType,occurredAt,
        payload:{kind:email?"HBCE_EMAIL_VERIFIED_V1":"HBCE_PHONE_VERIFIED_V1",channel:email?"EMAIL_OTP":"SMS_OTP",
          verificationEvidenceSha256:evidence,contactRecordId:contactId,contactObjectId:objectId,contactBindingSha256:bindingSha256,contactCiphertextSha256:ciphertextSha256,contactProfile:CONTACT_OBJECT_PROFILE}});
      const seqText=field(r,"event_seq");
      const seq=Number(seqText);
      if(!Number.isSafeInteger(seq)||seq<1||String(seq)!==seqText||links.has(seq)||rebuilt!==payloadDigest)return false;
      if(await createOnboardingSessionEventHash({eventSeq:seq,previousEventHash:previous,eventPayloadSha256:rebuilt})!==eventHash)return false;
      links.set(seq,{hash:eventHash,previous});
    }
    for(const [seq,link] of links){
      const predecessor=links.get(seq-1);
      if(predecessor&&predecessor.hash!==link.previous)return false;
    }
    return channels.size===2;
  }catch{return false;}
}

export async function readPilotContactEvidence(authority:OnboardingSessionAuthority):Promise<boolean>{
  const url=process.env.DATABASE_URL;
  if(process.env.HBCE_CLIENT_UAT!=="contacts-only"||!isContactPilotApproved()||
     evaluateUatEnvironment(process.env).kind!=="preview"||!url||!isApprovedUatDatabase(url)||
     authority.issuedState!=="CONTACT_VERIFIED")return false;
  const sql=neon(url);
  const rows=await sql`
    SELECT vc.channel,vc.session_id,vc.event_id,vc.contact_record_id,vc.object_id,vc.scope_id,vc.profile,
      vc.subject_id,vc.onboarding_id,vc.verification_evidence_sha256,vc.binding_sha256,vc.ciphertext_sha256,
      p.kek_id,p.payload,p.wrapped_dek,
      to_char(vc.verified_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS verified_at,
      to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS occurred_at,
      to_char(t.issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS rotation_at,
      s.session_id AS source_session_id,t.session_id AS target_session_id,
      e.event_type,e.event_seq::text AS event_seq,e.event_payload_sha256,e.event_hash,e.previous_event_hash,
      prev.event_hash AS predecessor_hash
    FROM hbce_onboarding_sessions t
    JOIN hbce_onboarding_sessions s ON s.session_id=t.rotated_from_session_id
      AND s.subject_id=t.subject_id AND s.onboarding_id=t.onboarding_id
    JOIN hbce_onboardings o ON o.onboarding_id=t.onboarding_id AND o.subject_id=t.subject_id
    JOIN hbce_contact_object_evidence vc ON vc.session_id=s.session_id AND vc.subject_id=s.subject_id AND vc.onboarding_id=s.onboarding_id
    JOIN hbce_contact_object_private p ON p.object_id=vc.object_id AND p.scope_id=vc.scope_id AND p.ciphertext_sha256=vc.ciphertext_sha256
    JOIN hbce_onboarding_session_events e ON e.event_id=vc.event_id AND e.session_id=s.session_id
    JOIN hbce_onboarding_session_events prev ON prev.session_id=e.session_id AND prev.event_seq=e.event_seq-1
    WHERE t.session_id=${authority.sessionId} AND t.subject_id=${authority.subjectId} AND t.onboarding_id=${authority.onboardingId}
      AND t.issued_state='CONTACT_VERIFIED' AND s.issued_state='STARTED' AND o.revocation_state='clear'
      AND NOT EXISTS (SELECT 1 FROM hbce_ipr_verified_contacts old WHERE old.session_id=s.session_id)
      AND NOT EXISTS (SELECT 1 FROM hbce_ipr_recovery_consumptions rc WHERE rc.recovery_session_id=s.session_id)
      AND s.issued_at<=t.issued_at AND s.absolute_expires_at>t.issued_at
      AND t.issued_at<=statement_timestamp() AND t.absolute_expires_at>statement_timestamp()
      -- Bind the historical STARTED receipt to the exact source session.
      -- This is a notice observation, not legal approval or an issuance grant.
      AND (SELECT count(*) FROM hbce_onboarding_start_requests n
        WHERE n.session_id=s.session_id AND n.subject_id=s.subject_id AND n.onboarding_id=s.onboarding_id)=1
      AND EXISTS (SELECT 1 FROM hbce_onboarding_start_requests n
        WHERE n.session_id=s.session_id AND n.subject_id=s.subject_id AND n.onboarding_id=s.onboarding_id
          AND n.notice_version=${START_NOTICE_VERSION} AND n.notice_sha256=${START_NOTICE_SHA256}
          AND n.notice_accepted_at=n.created_at AND n.created_at=s.issued_at)
      AND vc.verified_at>=s.issued_at AND vc.verified_at<=e.occurred_at AND e.occurred_at<=t.issued_at
      AND date_trunc('milliseconds',vc.verified_at)=vc.verified_at
      AND date_trunc('milliseconds',e.occurred_at)=e.occurred_at
      AND date_trunc('milliseconds',t.issued_at)=t.issued_at
      AND EXISTS (SELECT 1 FROM hbce_onboarding_session_events c
        JOIN hbce_onboarding_session_events r ON r.session_id=c.session_id AND r.event_seq=c.event_seq+1
          AND r.previous_event_hash=c.event_hash AND r.event_type='SESSION_ROTATED' AND r.occurred_at=t.issued_at
        WHERE c.session_id=s.session_id AND c.event_type='CONTACT_VERIFIED' AND c.occurred_at=t.issued_at AND c.event_seq>e.event_seq)
      AND EXISTS (SELECT 1 FROM hbce_onboarding_session_events g WHERE g.session_id=t.session_id AND g.event_seq=0
        AND g.event_type='SESSION_CREATED' AND g.occurred_at=t.issued_at AND g.previous_event_hash IS NULL)
      AND NOT EXISTS (SELECT 1 FROM hbce_onboarding_session_events x WHERE x.session_id=t.session_id
        AND x.event_type IN ('SESSION_REVOKED','SESSION_ROTATED','SESSION_EXPIRED'))
      AND NOT EXISTS (SELECT 1 FROM hbce_onboarding_session_events x WHERE x.session_id=s.session_id
        AND x.event_type IN ('SESSION_REVOKED','SESSION_EXPIRED'))
    LIMIT 3
  `;
  return verifyPilotObjectRows(authority,rows);
}
