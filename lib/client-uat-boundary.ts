/** HBCE A123-P4-S: isolated first-registration preview, not production release. */
export const UAT_BRANCH = "integration/a123-p4-h-notice-20261215";
export const UAT_MODE = "registration-only";
const directHost = "ep-blue-river-bhq1zdf2.c-10.eu-central-1.aws.neon.tech";
const pooledHost = "ep-blue-river-bhq1zdf2-pooler.c-10.eu-central-1.aws.neon.tech";
export type UatEnv = Readonly<Record<string, string | undefined>>;
export type UatDecision = { readonly kind: "local" } | { readonly kind: "denied" } | { readonly kind: "preview"; readonly origin: string };
const denied = {kind: "denied"} as const;
const local = {kind: "local"} as const;
const safePages = new Set(["/", "/onboarding", "/onboarding/start", "/onboarding/phase-1", "/legal", "/privacy", "/security", "/robots.txt", "/favicon.ico", "/manifest.webmanifest"]);
const allowedKeys = new Set(["DATABASE_URL", "HBCE_CLIENT_UAT", "HBCE_APP_ORIGIN"]);
const riskyName = /^(HBCE_|DATABASE_|PG[A-Z_]|POSTGRES_|NEON_|VITE_NEON_|BLOB_|RESEND_|TWILIO_)/;
export function isApprovedUatDatabase(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    const ssl = u.searchParams.getAll("sslmode");
    // Reject unexpected routing / connection parameters; do not log the URL.
    if ([...u.searchParams.keys()].some(k => k !== "sslmode" && k !== "channel_binding")) return false;
    if (u.searchParams.getAll("channel_binding").length > 1) return false;
    const cb = u.searchParams.get("channel_binding");
    return (u.protocol === "postgresql:" || u.protocol === "postgres:") &&
      (u.hostname === directHost || u.hostname === pooledHost) &&
      (u.port === "" || u.port === "5432") && u.pathname === "/neondb" &&
      !!u.username && !!u.password && !u.hash && ssl.length === 1 &&
      (ssl[0] === "require" || ssl[0] === "verify-ca" || ssl[0] === "verify-full") &&
      (cb === null || cb === "require");
  } catch { return false; }
}
function neutralized(key: string, value: string): boolean {
  if (key === "HBCE_OTP_DEV_ECHO") return value === "false";
  if (key === "HBCE_OTP_MAX_ATTEMPTS" || key === "HBCE_OTP_TTL_SECONDS") return value === "0";
  return value === "HBCE_UAT_DISABLED";
}
export function evaluateUatEnvironment(env: UatEnv): UatDecision {
  // Retain original local unit-test behavior; cloud deployments never take this branch.
  if (!env.VERCEL && !env.VERCEL_ENV && !env.HBCE_CLIENT_UAT &&
      (env.NODE_ENV === "test" || env.NODE_ENV === "development")) return local;
  if (env.VERCEL_ENV !== "preview" || env.HBCE_CLIENT_UAT !== UAT_MODE ||
      env.VERCEL_GIT_COMMIT_REF !== UAT_BRANCH || !isApprovedUatDatabase(env.DATABASE_URL)) return denied;
  const host = env.VERCEL_BRANCH_URL;
  if (!host || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(host)) return denied;
  const origin = `https://${host}`;
  if (env.HBCE_APP_ORIGIN !== origin && env.HBCE_APP_ORIGIN !== "https://disabled.invalid") return denied;
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && value !== "" && riskyName.test(key) && !allowedKeys.has(key) && !neutralized(key, value)) return denied;
  }
  return {kind: "preview", origin};
}
export function allowsUatRequest(path: string, method: string): boolean {
  if (path === "/api/onboarding/start") return method === "GET" || method === "POST";
  if (method !== "GET" && method !== "HEAD") return false;
  return safePages.has(path) || path.startsWith("/_next/static/");
}
