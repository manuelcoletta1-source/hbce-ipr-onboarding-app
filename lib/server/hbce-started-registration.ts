import "server-only";
import {neon} from "@neondatabase/serverless";

import {
  evaluateUatEnvironment,
  isApprovedUatDatabase
} from "../client-uat-boundary";

import {
  START_NOTICE_VERSION,
  START_NOTICE_SHA256
} from "../onboarding-start-notice";

import {
  evaluateOnboardingSessionAuthority,
  type OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  createNeonOnboardingSessionRepository
} from "./neon-onboarding-session-repository";

import {
  isValidOnboardingSessionCookieToken
} from "./onboarding-session-cookie";

import {
  sha256OnboardingSessionToken
} from "./onboarding-session-token";

export async function assertStartedNoticeReceipt(
  authority: OnboardingSessionAuthority,
  url: string
): Promise<void> {
  if (
    !isApprovedUatDatabase(url) ||
    authority.issuedState !== "STARTED"
  ) {
    throw new Error("START_RECEIPT_SCOPE_DENIED");
  }

  const sql = neon(url);
    const receipts = await sql`
      SELECT 1 AS accepted
      FROM hbce_onboarding_start_requests r
      JOIN hbce_onboarding_sessions s
        ON s.session_id = r.session_id
        AND s.subject_id = r.subject_id
        AND s.onboarding_id = r.onboarding_id
      JOIN hbce_onboardings o
        ON o.onboarding_id = r.onboarding_id
        AND o.subject_id = r.subject_id
      WHERE r.session_id = ${authority.sessionId}
        AND r.subject_id = ${authority.subjectId}
        AND r.onboarding_id = ${authority.onboardingId}
        AND r.notice_version = ${START_NOTICE_VERSION}
        AND r.notice_sha256 = ${START_NOTICE_SHA256}
        AND r.notice_accepted_at = r.created_at
        AND r.created_at = s.issued_at
        AND s.issued_state = 'STARTED'
        AND s.absolute_expires_at > statement_timestamp()
        AND o.revocation_state = 'clear'
        AND NOT EXISTS (
          SELECT 1 FROM hbce_onboarding_session_events e
          WHERE e.session_id = s.session_id
          AND e.event_type IN (
            'SESSION_REVOKED',
            'SESSION_ROTATED',
            'SESSION_EXPIRED'
          )
        )
      LIMIT 2
    `;

    if (
      receipts.length !== 1 ||
      receipts[0]?.accepted !== 1
    ) {
      throw new Error("CONTACT_NOTICE_REQUIRED");
    }
}

export async function readPreviewStartedRegistration(
  rawToken: unknown
): Promise<boolean> {
  try {
    const env=evaluateUatEnvironment(process.env);
    const url=process.env.DATABASE_URL;

    if (
      env.kind !== "preview" ||
      !url ||
      !isApprovedUatDatabase(url) ||
      !isValidOnboardingSessionCookieToken(rawToken)
    ) return false;

    const digest=sha256OnboardingSessionToken(rawToken);

    const state=await createNeonOnboardingSessionRepository()
      .getByTokenSha256(digest);

    if (!state || state.session.tokenSha256 !== digest)
      return false;

    const decision=evaluateOnboardingSessionAuthority({
      trustState:state,
      now:new Date().toISOString(),
      requiredState:"STARTED"
    });

    if (
      !decision.ok ||
      decision.authority.issuedState !== "STARTED"
    ) return false;

    await assertStartedNoticeReceipt(
      decision.authority,url
    );

    return true;
  } catch {
    return false;
  }
}
