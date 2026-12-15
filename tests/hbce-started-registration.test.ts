import {
  afterEach,beforeEach,describe,expect,it,vi
} from "vitest";

vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>({
  sql:vi.fn(),
  neon:vi.fn(),
  lookup:vi.fn()
}));

vi.mock("@neondatabase/serverless",()=>({
  neon:mocks.neon
}));

vi.mock("../lib/server/neon-onboarding-session-repository",()=>({
  ONBOARDING_SESSION_IDLE_TTL_SECONDS:1800,
  createNeonOnboardingSessionRepository:()=>({
    getByTokenSha256:mocks.lookup
  })
}));

import {
  readPreviewStartedRegistration
} from "../lib/server/hbce-started-registration";

import {
  sha256OnboardingSessionToken
} from "../lib/server/onboarding-session-token";

import {
  START_NOTICE_VERSION,
  START_NOTICE_SHA256
} from "../lib/onboarding-start-notice";

import {UAT_BRANCH} from "../lib/client-uat-boundary";

const token=Buffer.alloc(32,7).toString("base64url");
const digest=sha256OnboardingSessionToken(token);

const state={
  session:{
    sessionId:"session_SYNTHETIC",
    subjectId:"subject_SYNTHETIC",
    onboardingId:"onboarding_SYNTHETIC",
    tokenSha256:digest,
    issuedState:"STARTED",
    absoluteExpiresAt:"2026-12-15T20:00:00.000Z"
  },
  lastActivityAt:"2026-12-15T17:00:00.000Z",
  rotated:false,revoked:false,expiredEvent:false,
  emailVerified:false,phoneVerified:false,contactVerified:false
};

beforeEach(()=>{
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T17:05:00.000Z"));

  const env={
    VERCEL:"1",
    VERCEL_ENV:"preview",
    VERCEL_GIT_COMMIT_REF:UAT_BRANCH,
    VERCEL_BRANCH_URL:"hbce-uat-example.vercel.app",
    HBCE_CLIENT_UAT:"registration-only",
    HBCE_APP_ORIGIN:"https://disabled.invalid",
    DATABASE_URL:"postgresql://fixture:synthetic@ep-blue-river-bhq1zdf2.c-10.eu-central-1.aws.neon.tech/neondb?sslmode=require"
  };

  for(const [k,v] of Object.entries(env))
    vi.stubEnv(k,v);

  mocks.lookup.mockResolvedValue(state);
  mocks.neon.mockReturnValue(mocks.sql);
  mocks.sql.mockResolvedValue([{accepted:1}]);
});

afterEach(()=>{
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("P7-A canonical registration receipt",()=>{
  it("binds the opaque session and exact V2 receipt",async()=>{
    expect(await readPreviewStartedRegistration(token))
      .toBe(true);

    expect(mocks.lookup).toHaveBeenCalledWith(digest);

    const call=mocks.sql.mock.calls[0];
    if (!call) {
      throw new Error("Expected receipt query");
    }
    const [, ...args]=call;

    expect(args).toEqual([
      state.session.sessionId,
      state.session.subjectId,
      state.session.onboardingId,
      START_NOTICE_VERSION,
      START_NOTICE_SHA256
    ]);
  });

  it("denies malformed cookies",async()=>{
    expect(await readPreviewStartedRegistration("invalid"))
      .toBe(false);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("denies an absent canonical session",async()=>{
    mocks.lookup.mockResolvedValue(null);
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
    expect(mocks.sql).not.toHaveBeenCalled();
  });

  it("denies a mismatched session digest",async()=>{
    mocks.lookup.mockResolvedValue({
      ...state,session:{...state.session,tokenSha256:"a".repeat(64)}
    });
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
  });

  it.each(["rotated","revoked","expiredEvent"])(
    "denies inactive session: %s",async(field)=>{
      mocks.lookup.mockResolvedValue({...state,[field]:true});
      expect(await readPreviewStartedRegistration(token))
        .toBe(false);
      expect(mocks.sql).not.toHaveBeenCalled();
    }
  );

  it("denies idle expiry",async()=>{
    vi.setSystemTime(new Date("2026-12-15T17:30:00.000Z"));
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
  });

  it.each([
    {rows:[]},
    {rows:[{accepted:0}]},
    {rows:[{accepted:1},{accepted:1}]}
  ])("denies missing or ambiguous V2 evidence",async({rows})=>{
    mocks.sql.mockResolvedValue(rows);
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
  });

  it("fails closed on database failure",async()=>{
    mocks.sql.mockRejectedValue(new Error("synthetic failure"));
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
  });

  it("denies production use",async()=>{
    vi.stubEnv("VERCEL_ENV","production");
    expect(await readPreviewStartedRegistration(token))
      .toBe(false);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
});
