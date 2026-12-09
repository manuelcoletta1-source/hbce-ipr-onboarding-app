import { IPR_V4_PROFILE } from "./ipr-v4-profile";

export type IprV4ContactView =
  | "CONFIRMED"
  | "NOT_CONFIRMED"
  | "SESSION_REQUIRED"
  | "UNAVAILABLE";

export function classifyIprV4ContactView(
  status: number,
  payload: unknown
): IprV4ContactView {
  if (status === 401) return "SESSION_REQUIRED";
  if (status === 403) return "NOT_CONFIRMED";
  if (status !== 200) return "UNAVAILABLE";

  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return "UNAVAILABLE";
  }

  const p = payload as Record<string, unknown>;

  if (
    p.ok === true &&
    p.profile === IPR_V4_PROFILE &&
    p.gate === 1 &&
    p.framework === "UNEBDO" &&
    p.source === "SERVER_SESSION_AUTHORITY" &&
    p.contact_status === "CONTACT_VERIFIED" &&
    p.civil_identity_verified === false &&
    p.fiscal_identity_verified === false &&
    p.certificate_issued === false &&
    p.profile_activated === false &&
    p.runtime_access_authorized === false &&
    p.decision === "HOLD"
  ) {
    return "CONFIRMED";
  }

  return "UNAVAILABLE";
}
