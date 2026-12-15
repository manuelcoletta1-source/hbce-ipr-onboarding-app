import {
  describe,it,expect,vi,afterEach
} from "vitest";

vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>({sql:vi.fn()}));

vi.mock("@neondatabase/serverless",()=>({
  neon:mocks.sql
}));

import {
  effectiveUatMode,
  allowsUatRequest,
  isContactPilotApproved
} from "../lib/client-uat-boundary";

import {assertRecoveryContactAuthority}
  from "../lib/server/ipr-recovery-contact-authority";

import type {OnboardingSessionAuthority}
  from "../lib/server/onboarding-session-authority";

afterEach(()=>vi.unstubAllEnvs());

describe("HBCE contact privacy hold",()=>{

 it("does not imply approval",()=>{
   expect(isContactPilotApproved()).toBe(false);
 });

 it("keeps the registration route operational",()=>{
   const mode=effectiveUatMode({
     HBCE_CLIENT_UAT:"contacts-only"
   });
   expect(mode).toBe("registration-only");
   expect(allowsUatRequest(
     "/api/onboarding/start","POST",mode
   )).toBe(true);
 });

 it("blocks all contact verification routes",()=>{
   const mode=effectiveUatMode({
     HBCE_CLIENT_UAT:"contacts-only"
   });

   for(const path of [
     "/api/onboarding/email/send-code",
     "/api/onboarding/email/verify-code",
     "/api/onboarding/phone/send-code",
     "/api/onboarding/phone/verify-code"
   ]){
     expect(allowsUatRequest(
       path,"POST",mode
     )).toBe(false);
   }
 });

 it("cannot be released by a generic approval flag",()=>{
   expect(effectiveUatMode({
     HBCE_CLIENT_UAT:"contacts-only",
     HBCE_PRODUCTION_RELEASE:"APPROVED",
     HBCE_UAT_CONTACT_APPROVED:"true"
   })).toBe("registration-only");
 });

 it("denies direct contact authority before database access",async()=>{
   vi.stubEnv("HBCE_CLIENT_UAT","contacts-only");
   vi.stubEnv("HBCE_PRODUCTION_MODE","");

   const authority={
     sessionId:"session_SYNTHETIC",
     subjectId:"subject_SYNTHETIC",
     onboardingId:"onboarding_SYNTHETIC",
     issuedState:"STARTED"
   } as OnboardingSessionAuthority;

   await expect(assertRecoveryContactAuthority(
     authority,"EMAIL","synthetic@example.test"
   )).rejects.toThrow(
     "CONTACT_PRIVACY_APPROVAL_REQUIRED"
   );

   expect(mocks.sql).not.toHaveBeenCalled();
 });
});
