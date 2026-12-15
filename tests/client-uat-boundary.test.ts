import {describe, it, expect} from "vitest";
import {evaluateUatEnvironment, allowsUatRequest, isApprovedUatDatabase, UAT_BRANCH} from "../lib/client-uat-boundary";
const direct = "postgresql://fixture:synthetic@ep-blue-river-bhq1zdf2.c-10.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const env = {NODE_ENV:"production", VERCEL:"1", VERCEL_ENV:"preview", VERCEL_GIT_COMMIT_REF:UAT_BRANCH, VERCEL_BRANCH_URL:"hbce-uat-example.vercel.app", HBCE_APP_ORIGIN:"https://disabled.invalid", HBCE_CLIENT_UAT:"registration-only", DATABASE_URL:direct, HBCE_OTP_DEV_ECHO:"false", HBCE_OTP_MAX_ATTEMPTS:"0", BLOB_READ_WRITE_TOKEN:"HBCE_UAT_DISABLED"};
describe("A123-P4-S client registration boundary", () => {
  it("accepts exact isolated preview", () => expect(evaluateUatEnvironment(env)).toEqual({kind:"preview", origin:"https://hbce-uat-example.vercel.app"}));
  it("accepts the approved pooled endpoint", () => expect(isApprovedUatDatabase(direct.replace("bhq1zdf2.", "bhq1zdf2-pooler."))).toBe(true));
  it("rejects the EU main endpoint", () => expect(isApprovedUatDatabase(direct.replace("ep-blue-river-bhq1zdf2", "ep-polished-grass-bhnt3rm2"))).toBe(false));
  it("rejects alternate host", () => expect(isApprovedUatDatabase(direct.replace(".neon.tech", ".neon.tech.example.com"))).toBe(false));
  it("rejects alternate database", () => expect(isApprovedUatDatabase(direct.replace("/neondb?", "/other?"))).toBe(false));
  it("rejects downgraded SSL", () => expect(isApprovedUatDatabase(direct.replace("sslmode=require", "sslmode=disable"))).toBe(false));
  it("rejects extra URL options", () => expect(isApprovedUatDatabase(direct+"&options=anything")).toBe(false));
  it("rejects production", () => expect(evaluateUatEnvironment({...env,VERCEL_ENV:"production"})).toEqual({kind:"denied"}));
  it("rejects wrong branch", () => expect(evaluateUatEnvironment({...env,VERCEL_GIT_COMMIT_REF:"main"})).toEqual({kind:"denied"}));
  it("rejects unapproved origin", () => expect(evaluateUatEnvironment({...env,HBCE_APP_ORIGIN:"https://hbce-ipr-onboarding-app.vercel.app"})).toEqual({kind:"denied"}));
  it("rejects shared provider credentials", () => expect(evaluateUatEnvironment({...env,RESEND_API_KEY:"fixture-unapproved"})).toEqual({kind:"denied"}));
  it("rejects shared alternative database credentials", () => expect(evaluateUatEnvironment({...env,PGPASSWORD:"fixture-unapproved"})).toEqual({kind:"denied"}));
  it("denies missing mode", () => expect(evaluateUatEnvironment({...env,HBCE_CLIENT_UAT:undefined})).toEqual({kind:"denied"}));
  it("preserves local test behavior", () => expect(evaluateUatEnvironment({NODE_ENV:"test"})).toEqual({kind:"local"}));
  it("permits first registration only", () => {
    expect(allowsUatRequest("/api/onboarding/start","POST")).toBe(true);
    expect(allowsUatRequest("/onboarding/phase-1","GET")).toBe(true);
    for (const p of ["/api/onboarding/email/send-code","/api/onboarding/phone/send-code","/api/ipr-card/issue","/api/certificate/activate","/api/access/joker-c2","/api/admin/customer-recovery","/api/internal/iospace/consume"]) expect(allowsUatRequest(p,"POST")).toBe(false);
    expect(allowsUatRequest("/onboarding/start","POST")).toBe(false);
  });
});


describe("A123-P5-B contact-only boundary", () => {
  const contactEnv = {...env, HBCE_CLIENT_UAT:"contacts-only", HBCE_OTP_SECRET:"1".repeat(64), HBCE_PHONE_OTP_SECRET:"2".repeat(64), HBCE_PHONE_RATE_LIMIT_SECRET:"3".repeat(64), HBCE_CONTACT_CUSTODY_KEY:"4".repeat(64), HBCE_CONTACT_LOOKUP_KEY:"5".repeat(64), HBCE_UAT_ALLOWLIST_KEY:"6".repeat(64), HBCE_UAT_EMAIL_HMAC:"7".repeat(64), HBCE_UAT_PHONE_HMAC:"8".repeat(64), HBCE_CONTACT_CUSTODY_KEY_ID:"fixture-custody", HBCE_CONTACT_LOOKUP_KEY_ID:"fixture-lookup", HBCE_EMAIL_PROVIDER:"resend", HBCE_EMAIL_FROM:"fixture@example.invalid", RESEND_API_KEY:"re_fixture", HBCE_SMS_PROVIDER:"twilio_verify", TWILIO_ACCOUNT_SID:"AC"+"a".repeat(32), TWILIO_AUTH_TOKEN:"b".repeat(32), TWILIO_VERIFY_SERVICE_SID:"VA"+"c".repeat(32)};
  it("accepts isolated contact configuration", () => expect(evaluateUatEnvironment(contactEnv).kind).toBe("preview"));
  it("denies missing contact allowlist", () => expect(evaluateUatEnvironment({...contactEnv,HBCE_UAT_EMAIL_HMAC:undefined}).kind).toBe("denied"));
  it("denies shared crypto keys", () => expect(evaluateUatEnvironment({...contactEnv,HBCE_CONTACT_LOOKUP_KEY:contactEnv.HBCE_CONTACT_CUSTODY_KEY}).kind).toBe("denied"));
  it("denies OTP echo", () => expect(evaluateUatEnvironment({...contactEnv,HBCE_OTP_DEV_ECHO:"true"}).kind).toBe("denied"));
  it("denies unrelated credential", () => expect(evaluateUatEnvironment({...contactEnv,BLOB_READ_WRITE_TOKEN:"real-token"}).kind).toBe("denied"));
  it("allows only contact routes in addition to registration", () => {
    for (const path of ["/api/onboarding/email/send-code","/api/onboarding/email/verify-code","/api/onboarding/phone/send-code","/api/onboarding/phone/verify-code"]) {
      expect(allowsUatRequest(path,"POST","contacts-only")).toBe(true);
      expect(allowsUatRequest(path,"GET","contacts-only")).toBe(false);
      expect(allowsUatRequest(path,"POST","registration-only")).toBe(false);
    }
    expect(allowsUatRequest("/api/onboarding/contact-status","GET","contacts-only")).toBe(true);
    for (const path of ["/api/onboarding/gate-01","/api/ipr-card/issue","/api/onboarding/session/recover","/api/internal/iospace/consume","/api/access/joker-c2"]) expect(allowsUatRequest(path,"POST","contacts-only")).toBe(false);
  });
});
