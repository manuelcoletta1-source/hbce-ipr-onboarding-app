import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));

import {
 createCanonicalAuditEventPayloadSha256,
 createCanonicalAuditEventHash
} from "../lib/server/onboarding-canonical-audit-crypto";

import {
 createOnboardingSessionEventPayloadSha256,
 createOnboardingSessionEventHash
} from "../lib/server/onboarding-session-event-crypto";

describe("HBCE exact legacy runtime digest parity",()=>{
 it("preserves the registration audit digest",async()=>{
  const digest=await createCanonicalAuditEventPayloadSha256({
   eventId:"evt_fixture",
   onboardingId:"onb_fixture",
   subjectId:"sub_fixture",
   revision:0,
   eventType:"ONBOARDING_STARTED",
   decisionState:"accepted",
   occurredAt:"2026-01-01T00:00:00.000Z",
   canonicalStateSha256:"a".repeat(64),
   payload:{
    kind:"HBCE_ONBOARDING_START_V1",
    notice:{
     version:"fixture-v1",
     sha256:"b".repeat(64),
     termsAccepted:true,
     privacyAcknowledged:true
    }
   }
  });

  expect(digest).toBe(
   "3462237195f88228e78192b7d0c5c027df3904be9a0b661df645d248486e435f"
  );

  expect(await createCanonicalAuditEventHash({
   revision:0,
   previousEventHash:null,
   eventPayloadSha256:digest
  })).toBe(
   "b6a6abcd5a7b12b75a04d32ebde1cec73d641f180201afe34e91bd0ba0ea1b42"
  );
 });

 it("preserves the session genesis digest",async()=>{
  const digest=await createOnboardingSessionEventPayloadSha256({
   eventId:"evt_session_fixture",
   sessionId:"session_fixture",
   eventType:"SESSION_CREATED",
   occurredAt:"2026-01-01T00:00:00.000Z",
   payload:{kind:"HBCE_ONBOARDING_START_SESSION_V1"}
  });

  expect(digest).toBe(
   "34167c4db26b1a43e695d4d86abed49f0fb9401a33b2f9f90f9a6c28e907d722"
  );

  expect(await createOnboardingSessionEventHash({
   eventSeq:0,
   previousEventHash:null,
   eventPayloadSha256:digest
  })).toBe(
   "b7eb7a4e6784e8af3cc1d67d97e2f6dde546f11849f644c34ba67cc049539fd9"
  );
 });
});
