import "server-only";
import { createNeonOnboardingSessionRepository, type OnboardingSessionRepository } from "@/lib/server/neon-onboarding-session-repository";
import { evaluateOnboardingSessionAuthority } from "@/lib/server/onboarding-session-authority";
import { isValidOnboardingSessionCookieToken } from "@/lib/server/onboarding-session-cookie";
import { sha256OnboardingSessionToken } from "@/lib/server/onboarding-session-token";

// Read-only page projection. Never return credentials, identifiers or grants to React.
// API requests still need their own current authorization at use.
export async function inspectRegistration(
  token: string | undefined,
  repository?: Pick<OnboardingSessionRepository, "getByTokenSha256">,
  clock = () => new Date().toISOString()
): Promise<"NEW" | "RESTART" | "RESUME" | "HOLD"> {
  if (token === undefined) return "NEW";
  if (!isValidOnboardingSessionCookieToken(token)) return "RESTART";
  try {
    const hash = sha256OnboardingSessionToken(token);
    const db = repository ?? createNeonOnboardingSessionRepository();
    const trustState = await db.getByTokenSha256(hash);
    if (!trustState) return "RESTART";
    const { session } = trustState;
    const now = clock();
    if (session.tokenSha256 !== hash ||
        !session.subjectId || !session.onboardingId || !session.sessionId ||
        !["STARTED", "CONTACT_VERIFIED"].includes(session.issuedState) ||
        ![trustState.revoked, trustState.rotated, trustState.expiredEvent].every(v => typeof v === "boolean") ||
        !Number.isFinite(Date.parse(session.issuedAt)) ||
        Date.parse(session.issuedAt) > Date.parse(now)) return "HOLD";
    const result = evaluateOnboardingSessionAuthority({
      trustState, now, requiredState: session.issuedState
    });
    if (result.ok) return "RESUME";
    return ["SESSION_ROTATED","SESSION_REVOKED","SESSION_EXPIRED_EVENT",
      "SESSION_ABSOLUTE_EXPIRED","SESSION_IDLE_EXPIRED"].includes(result.code)
      ? "RESTART" : "HOLD";
  } catch {
    return "HOLD";
  }
}
