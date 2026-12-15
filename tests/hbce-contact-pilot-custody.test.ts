import {
  afterEach,beforeEach,describe,it,expect,vi
} from "vitest";

const mocks=vi.hoisted(()=>({
  approved:vi.fn(),
  environment:vi.fn()
}));

// Synthetic approval only. The real approval function
// remains unchanged and returns false.
vi.mock("../lib/client-uat-boundary",async(importOriginal)=>{
  const actual=await importOriginal<
    typeof import("../lib/client-uat-boundary")
  >();

  return {
    ...actual,
    isContactPilotApproved:mocks.approved,
    evaluateUatEnvironment:mocks.environment
  };
});

import {
  NeonOnboardingSessionEventCommands,
  type RecordContactVerificationEventInput,
  type RotateContactVerifiedSessionInput
} from "../lib/server/neon-onboarding-session-event-commands";

import type {
  OnboardingSessionDatabaseExecutor
} from "../lib/server/neon-onboarding-session-repository";

import {
  createOnboardingSessionEventPayloadSha256
} from "../lib/server/onboarding-session-event-crypto";

import {createHash} from "node:crypto";
import {CONTACT_OBJECT_PROFILE,authenticateContactObject} from "../lib/server/hbce-contact-object-custody";
import {withPilotContactKek} from "../lib/server/hbce-contact-pilot-kek";

const at="2026-12-15T17:10:00.000Z";
const evidence="a".repeat(64);

function harness(){
  const query=vi.fn<OnboardingSessionDatabaseExecutor["query"]>();
  const transaction=vi.fn<OnboardingSessionDatabaseExecutor["transaction"]>();

  return {
    transaction,
    commands:new NeonOnboardingSessionEventCommands({
      query,transaction
    })
  };
}

function factor(
  eventType:"EMAIL_VERIFIED"|"PHONE_VERIFIED"="EMAIL_VERIFIED"
):RecordContactVerificationEventInput {
  const email=eventType==="EMAIL_VERIFIED";

  return {
    sessionId:"session_SYNTHETIC",
    eventType,
    occurredAt:at,
    createdAt:at,
    payload:{
      kind:email?"HBCE_EMAIL_VERIFIED_V1":"HBCE_PHONE_VERIFIED_V1",
      channel:email?"EMAIL_OTP":"SMS_OTP",
      verificationEvidenceSha256:evidence
    },
    verifiedContact:{
      contact:email?"synthetic@example.test":"+39000000000",
      subjectId:"subject_SYNTHETIC",
      onboardingId:"onboarding_SYNTHETIC",
      evidenceSha256:evidence,
      verifiedAt:at
    }
  };
}

const rotation:RotateContactVerifiedSessionInput={
  sourceSessionId:"session_SYNTHETIC",
  newSessionId:"session_ROTATED",
  newTokenSha256:"b".repeat(64),
  issuedAt:at,
  absoluteExpiresAt:"2026-12-16T01:10:00.000Z",
  createdAt:at,
  contactVerifiedPayload:{
    kind:"HBCE_CONTACT_VERIFIED_V1"
  },
  rotatedPayload:{
    kind:"HBCE_CONTACT_VERIFIED_ROTATION_V1"
  },
  newSessionCreatedPayload:{
    kind:"HBCE_CONTACT_VERIFIED_SESSION_V1",
    issuedState:"CONTACT_VERIFIED"
  }
};

beforeEach(()=>{
  vi.resetAllMocks();

  vi.stubEnv("HBCE_CLIENT_UAT","contacts-only");
  vi.stubEnv("HBCE_GATE01_PREVIEW","0");

  vi.stubEnv("HBCE_CONTACT_CUSTODY_KEY","1".repeat(64));
  vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY","2".repeat(64));
  vi.stubEnv("HBCE_CONTACT_CUSTODY_KEY_ID","LAB-CUSTODY");
  vi.stubEnv("HBCE_CONTACT_LOOKUP_KEY_ID","LAB-LOOKUP");

  mocks.approved.mockReturnValue(true);

  mocks.environment.mockReturnValue({
    kind:"preview",
    origin:"https://synthetic.vercel.app"
  });
});

afterEach(()=>vi.unstubAllEnvs());

describe("P7-E client contact custody",()=>{

  it.each(["EMAIL_VERIFIED","PHONE_VERIFIED"] as const)(
    "binds %s to encrypted custody",async(eventType)=>{
      const h=harness();
      const input=factor(eventType);

      h.transaction.mockImplementation(async(statements)=>{
        expect(statements).toHaveLength(4);

        const event=statements[1],evidence=statements[2],custody=statements[3];
        if(!event||!evidence||!custody)throw Error("Expected object custody statements");
        expect(evidence.query).toContain("INSERT INTO hbce_contact_object_evidence");
        expect(custody.query).toContain("INSERT INTO hbce_contact_object_private");
        expect(statements.every(st=>!st.query.includes("INSERT INTO hbce_ipr_verified_contacts"))).toBe(true);
        const p=evidence.parameters,m=custody.parameters;
        const objectId=String(p[0]),scopeId=String(p[1]),contactId=String(p[2]),eventId=String(event.parameters[1]);
        const bindingSha256=String(p[10]),ciphertextSha256=String(p[11]);
        const payload=String(m[4]),wrappedDek=String(m[5]);
        expect(payload).not.toContain(input.verifiedContact!.contact);
        expect(createHash("sha256").update(payload,"utf8").digest("hex")).toBe(ciphertextSha256);
        expect(m.slice(0,3)).toEqual([objectId,scopeId,ciphertextSha256]);
        expect(withPilotContactKek(scopeId,kek=>kek.keyId===m[3]&&authenticateContactObject({
          scopeId,objectId,contactRecordId:contactId,subjectId:String(p[3]),onboardingId:String(p[4]),
          sessionId:input.sessionId,eventId,channel:eventType==="EMAIL_VERIFIED"?"EMAIL":"PHONE",
          verificationEvidenceSha256:String(p[9]),verifiedAt:String(p[12])},
          {profile:CONTACT_OBJECT_PROFILE,objectId,bindingSha256,ciphertextSha256},{payload,wrappedDek},kek))).toBe(true);
        const expected=await createOnboardingSessionEventPayloadSha256({eventId,sessionId:input.sessionId,eventType,occurredAt:at,
          payload:{...input.payload,contactRecordId:contactId,contactObjectId:objectId,contactBindingSha256:bindingSha256,
            contactCiphertextSha256:ciphertextSha256,contactProfile:CONTACT_OBJECT_PROFILE}});
        expect(event.parameters[3]).toBe(expected);

        return [
          [{session_id:input.sessionId}],
          [{
            event_id:eventId,
            session_id:input.sessionId,
            event_seq:"1",
            event_type:eventType,
            previous_event_hash:"a".repeat(64),
            event_hash:"b".repeat(64),
            event_payload_sha256:expected,
            occurred_at:at,
            created_at:at
          }],
          [{object_id:objectId}],
          [{object_id:objectId}]
        ];
      });

      await expect(
        h.commands.recordContactVerificationEvent(input)
      ).resolves.toMatchObject({eventType});

      expect(h.transaction).toHaveBeenCalledTimes(1);
    }
  );

  it("denies missing custody evidence",async()=>{
    const h=harness();

    const input={...factor()};
    delete input.verifiedContact;

    await expect(
      h.commands.recordContactVerificationEvent(input)
    ).rejects.toThrow("Verified contact custody is mandatory");

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("denies unapproved contact pilot",async()=>{
    const h=harness();
    mocks.approved.mockReturnValue(false);

    await expect(
      h.commands.recordContactVerificationEvent(factor())
    ).rejects.toThrow("CONTACT_CUSTODY_SCOPE_DENIED");

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("denies registration-only scope",async()=>{
    const h=harness();
    vi.stubEnv("HBCE_CLIENT_UAT","registration-only");

    await expect(
      h.commands.recordContactVerificationEvent(factor())
    ).rejects.toThrow("CONTACT_CUSTODY_SCOPE_DENIED");

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("denies invalid preview configuration",async()=>{
    const h=harness();

    mocks.environment.mockReturnValue({kind:"denied"});

    await expect(
      h.commands.recordContactVerificationEvent(factor())
    ).rejects.toThrow("CONTACT_CUSTODY_SCOPE_DENIED");

    expect(h.transaction).not.toHaveBeenCalled();
  });

  it("requires persisted contacts for session rotation",async()=>{
    const h=harness();

    h.transaction.mockResolvedValue([
      [{session_id:rotation.sourceSessionId}],
      [{
        session_id:rotation.newSessionId,
        onboarding_id:"onboarding_SYNTHETIC",
        subject_id:"subject_SYNTHETIC",
        token_sha256:rotation.newTokenSha256,
        issued_state:"CONTACT_VERIFIED",
        issued_at:rotation.issuedAt,
        absolute_expires_at:rotation.absoluteExpiresAt,
        rotated_from_session_id:rotation.sourceSessionId,
        created_at:rotation.createdAt
      }]
    ]);

    await expect(
      h.commands.rotateToContactVerified(rotation)
    ).resolves.toMatchObject({
      issuedState:"CONTACT_VERIFIED"
    });

    const call=h.transaction.mock.calls[0];
    if(!call) throw new Error("Expected transaction");

    const sql=call[0][1]?.query;

    expect(sql).toContain("hbce_contact_object_evidence");
    expect(sql).toContain("hbce_contact_object_private");
    expect(sql).toContain("count(DISTINCT vc.channel)");
  });

  it("denies rotation without pilot approval",async()=>{
    const h=harness();
    mocks.approved.mockReturnValue(false);

    await expect(
      h.commands.rotateToContactVerified(rotation)
    ).rejects.toThrow("CONTACT_CUSTODY_SCOPE_DENIED");

    expect(h.transaction).not.toHaveBeenCalled();
  });
});
