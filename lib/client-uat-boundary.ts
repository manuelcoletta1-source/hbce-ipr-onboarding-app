/** HBCE A123-P4-S: isolated first-registration preview, not production release. */
export const UAT_BRANCH = "integration/a123-p4-h-notice-20261215";
export const UAT_MODE = "registration-only";
export const PRODUCTION_REGISTRATION_MODE = "registration-candidate";
export const PRODUCTION_ORIGIN = "https://hbce-ipr-onboarding-app.vercel.app";
const productionDirectHost = "ep-super-lab-zaypqbgk.c-2.eu-west-2.aws.neon.tech";
const productionPooledHost = "ep-super-lab-zaypqbgk-pooler.c-2.eu-west-2.aws.neon.tech";
const directHost = "ep-blue-river-bhq1zdf2.c-10.eu-central-1.aws.neon.tech";
const pooledHost = "ep-blue-river-bhq1zdf2-pooler.c-10.eu-central-1.aws.neon.tech";
export type UatEnv = Readonly<Record<string, string | undefined>>;
export type UatDecision = { readonly kind: "local" } | { readonly kind: "denied" } | { readonly kind: "preview"; readonly origin: string } | { readonly kind: "production-registration"; readonly origin: string };
const denied = {kind: "denied"} as const;
const local = {kind: "local"} as const;
const safePages = new Set(["/", "/onboarding", "/onboarding/start", "/onboarding/phase-1", "/legal", "/privacy", "/security", "/robots.txt", "/favicon.ico", "/manifest.webmanifest"]);
const allowedKeys = new Set(["DATABASE_URL", "HBCE_CLIENT_UAT", "HBCE_APP_ORIGIN"]);
const contactSecrets = ["HBCE_OTP_SECRET", "HBCE_PHONE_OTP_SECRET", "HBCE_PHONE_RATE_LIMIT_SECRET", "HBCE_CONTACT_CUSTODY_KEY", "HBCE_CONTACT_LOOKUP_KEY", "HBCE_UAT_ALLOWLIST_KEY"] as const;
const contactDigests = ["HBCE_UAT_EMAIL_HMAC", "HBCE_UAT_PHONE_HMAC"] as const;
const contactKeys = new Set<string>([...contactSecrets, ...contactDigests, "HBCE_CONTACT_CUSTODY_KEY_ID", "HBCE_CONTACT_LOOKUP_KEY_ID", "HBCE_EMAIL_PROVIDER", "HBCE_EMAIL_FROM", "RESEND_API_KEY", "HBCE_SMS_PROVIDER", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID"]);
function validContactConfiguration(env: UatEnv): boolean {
  const secrets = contactSecrets.map(k => env[k] ?? "");
  if (!secrets.every(v => /^[0-9a-f]{64}$/.test(v)) || new Set(secrets).size !== secrets.length) return false;
  if (!contactDigests.every(k => /^[0-9a-f]{64}$/.test(env[k] ?? ""))) return false;
  if (env.HBCE_UAT_EMAIL_HMAC === env.HBCE_UAT_PHONE_HMAC) return false;
  if (!/^[A-Za-z0-9._:-]{1,160}$/.test(env.HBCE_CONTACT_CUSTODY_KEY_ID ?? "") || !/^[A-Za-z0-9._:-]{1,160}$/.test(env.HBCE_CONTACT_LOOKUP_KEY_ID ?? "") || env.HBCE_CONTACT_CUSTODY_KEY_ID === env.HBCE_CONTACT_LOOKUP_KEY_ID) return false;
  return env.HBCE_OTP_DEV_ECHO === "false" && env.HBCE_EMAIL_PROVIDER === "resend" && !!env.HBCE_EMAIL_FROM && env.HBCE_EMAIL_FROM !== "HBCE_UAT_DISABLED" && /^re_[A-Za-z0-9_-]+$/.test(env.RESEND_API_KEY ?? "") && env.HBCE_SMS_PROVIDER === "twilio_verify" && /^AC[0-9a-fA-F]{32}$/.test(env.TWILIO_ACCOUNT_SID ?? "") && /^[0-9a-fA-F]{32}$/.test(env.TWILIO_AUTH_TOKEN ?? "") && /^VA[0-9a-fA-F]{32}$/.test(env.TWILIO_VERIFY_SERVICE_SID ?? "");
}
const riskyName = /^(HBCE_|DATABASE_|PG[A-Z_]|POSTGRES_|NEON_|VITE_NEON_|BLOB_|RESEND_|TWILIO_)/;
function isDatabaseForHosts(value: string | undefined, hosts: readonly string[]): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    const ssl = u.searchParams.getAll("sslmode");
    // Reject unexpected routing / connection parameters; do not log the URL.
    if ([...u.searchParams.keys()].some(k => k !== "sslmode" && k !== "channel_binding")) return false;
    if (u.searchParams.getAll("channel_binding").length > 1) return false;
    const cb = u.searchParams.get("channel_binding");
    return (u.protocol === "postgresql:" || u.protocol === "postgres:") &&
      hosts.includes(u.hostname) &&
      (u.port === "" || u.port === "5432") && u.pathname === "/neondb" &&
      !!u.username && !!u.password && !u.hash && ssl.length === 1 &&
      (ssl[0] === "require" || ssl[0] === "verify-ca" || ssl[0] === "verify-full") &&
      (cb === null || cb === "require");
  } catch { return false; }
}
export function isApprovedUatDatabase(value: string | undefined): boolean {
  return isDatabaseForHosts(value, [directHost, pooledHost]);
}
export function isApprovedProductionDatabase(value: string | undefined): boolean {
  return isDatabaseForHosts(value, [productionDirectHost, productionPooledHost]);
}
// Configuration gates are not evidence of release approval. No activation by this patch.
export function evaluateProductionRegistration(env: UatEnv): UatDecision {
  if (env.NODE_ENV !== "production" || env.VERCEL !== "1" || env.VERCEL_ENV !== "production" ||
      env.VERCEL_GIT_COMMIT_REF !== "main" || env.HBCE_PRODUCTION_MODE !== PRODUCTION_REGISTRATION_MODE ||
      env.HBCE_PRODUCTION_RELEASE !== "APPROVED" || env.HBCE_APP_ORIGIN !== PRODUCTION_ORIGIN ||
      !isApprovedProductionDatabase(env.DATABASE_URL) || env.HBCE_CLIENT_UAT ||
      Object.entries(env).some(([k,v]) => k.startsWith("HBCE_UAT_") && !!v) ||
      (env.HBCE_GATE01_PREVIEW !== undefined && !["", "0", "false"].includes(env.HBCE_GATE01_PREVIEW)) ||
      (env.HBCE_OTP_DEV_ECHO !== undefined && !["", "false"].includes(env.HBCE_OTP_DEV_ECHO))) return denied;
  return {kind: "production-registration", origin: PRODUCTION_ORIGIN};
}
function neutralized(key: string, value: string): boolean {
  if (key === "HBCE_OTP_DEV_ECHO") return value === "false";
  if (key === "HBCE_OTP_MAX_ATTEMPTS" || key === "HBCE_OTP_TTL_SECONDS") return value === "0";
  return value === "HBCE_UAT_DISABLED";
}
export function evaluateUatEnvironment(env: UatEnv): UatDecision {
  if (env.VERCEL_ENV === "production") return evaluateProductionRegistration(env);
  if (env.HBCE_PRODUCTION_MODE || env.HBCE_PRODUCTION_RELEASE) return denied;
  // Retain original local unit-test behavior; cloud deployments never take this branch.
  if (!env.VERCEL && !env.VERCEL_ENV && !env.HBCE_CLIENT_UAT &&
      (env.NODE_ENV === "test" || env.NODE_ENV === "development")) return local;
  const contacts = env.HBCE_CLIENT_UAT === "contacts-only";
  if (env.VERCEL_ENV !== "preview" || (!contacts && env.HBCE_CLIENT_UAT !== UAT_MODE) ||
      env.VERCEL_GIT_COMMIT_REF !== UAT_BRANCH || !isApprovedUatDatabase(env.DATABASE_URL)) return denied;
  const host = env.VERCEL_BRANCH_URL;
  if (!host || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(host)) return denied;
  const origin = `https://${host}`;
  if (env.HBCE_APP_ORIGIN !== origin && env.HBCE_APP_ORIGIN !== "https://disabled.invalid") return denied;
  if (contacts && !validContactConfiguration(env)) return denied;
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && value !== "" && riskyName.test(key) && !allowedKeys.has(key) && !(contacts && contactKeys.has(key)) && !neutralized(key, value)) return denied;
  }
  return {kind: "preview", origin};
}
export function allowsUatRequest(path: string, method: string, mode = UAT_MODE as string): boolean {
  if (mode === "contacts-only") {
    if (path === "/api/onboarding/contact-status") return method === "GET";
    if (["/api/onboarding/email/send-code", "/api/onboarding/email/verify-code", "/api/onboarding/phone/send-code", "/api/onboarding/phone/verify-code"].includes(path)) return method === "POST";
  }
  if (path === "/api/onboarding/start") return method === "GET" || method === "POST";
  if (method !== "GET" && method !== "HEAD") return false;
  return safePages.has(path) || path.startsWith("/_next/static/");
}

// No approved contact privacy instrument is bound yet.
// Changing deployment variables cannot release this hold.
export function isContactPilotApproved(): boolean {
  return false;
}

export function effectiveUatMode(env: UatEnv): string {
  return env.HBCE_CLIENT_UAT === "contacts-only" &&
    isContactPilotApproved()
    ? "contacts-only"
    : "registration-only";
}
