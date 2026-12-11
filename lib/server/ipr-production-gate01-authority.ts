import "server-only";

import {
  createHash,
  createPrivateKey,
  createPublicKey
} from "node:crypto";

export function resolveProductionGateTrust(
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now()
) {
  function deny(): never {
    throw new Error(
      "PRODUCTION_GATE01_AUTHORITY_UNAVAILABLE"
    );
  }

  if (
    env.VERCEL_ENV !== "production" ||
    env.HBCE_V4_PRODUCTION_GATE01_ENABLED !== "1" ||
    env.HBCE_GATE01_PREVIEW === "1" ||
    env.HBCE_APP_ORIGIN !==
      "https://hbce-ipr-onboarding-app.vercel.app"
  ) deny();

  const databaseUrl = env.DATABASE_URL;
  const host = env.HBCE_V4_PRODUCTION_DB_HOST;
  const database = env.HBCE_V4_PRODUCTION_DB_NAME;

  if (!databaseUrl || !host || !database) deny();

  try {
    const db = new URL(databaseUrl);

    if (
      !["postgres:", "postgresql:"].includes(db.protocol) ||
      db.hostname !== host ||
      db.pathname !== "/" + database ||
      (db.port !== "" && db.port !== "5432") ||
      db.hash !== "" ||
      !db.username || !db.password ||
      db.searchParams.getAll("sslmode").length !== 1 ||
      !["require", "verify-full"].includes(
        db.searchParams.get("sslmode") ?? ""
      ) ||
      databaseUrl === env.HBCE_GATE01_LAB_DATABASE_URL
    ) deny();

  } catch {
    deny();
  }

  const keyId =
    env.HBCE_V4_PRODUCTION_ISSUER_KEY_ID;

  const validFrom =
    env.HBCE_V4_PRODUCTION_ISSUER_VALID_FROM;

  const validUntil =
    env.HBCE_V4_PRODUCTION_ISSUER_VALID_UNTIL;

  const expectedPin =
    env.HBCE_V4_PRODUCTION_ISSUER_SPKI_SHA256;

  const publicPem =
    env.HBCE_V4_PRODUCTION_ISSUER_PUBLIC_KEY
      ?.replace(/\\n/g, "\n").trim();



  if (
    env.HBCE_V4_PRODUCTION_ISSUER_STATUS !== "ACTIVE" ||
    !keyId ||
    !/^HBCE-V4-PRODUCTION-ISSUER-[A-Z0-9]{2,32}$/.test(keyId) ||
    !validFrom || !validUntil ||
    !expectedPin ||
    !/^[0-9a-f]{64}$/.test(expectedPin) ||
    expectedPin === env.HBCE_LAB_ISSUER_SPKI_SHA256 ||
    !publicPem
  ) deny();

  const from = Date.parse(validFrom);
  const until = Date.parse(validUntil);

  if (
    !Number.isFinite(now) ||
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    from >= until ||
    now < from || now >= until ||
    new Date(from).toISOString() !== validFrom ||
    new Date(until).toISOString() !== validUntil
  ) deny();


  try {
    const publicKey = createPublicKey(publicPem);

    if (publicKey.asymmetricKeyType !== "ed25519") {
      deny();
    }

    const fingerprint = createHash("sha256")
      .update(publicKey.export({
        type: "spki",
        format: "der"
      }))
      .digest("hex");

    if (fingerprint !== expectedPin) deny();

    return {
      databaseUrl,
      publicKey,
      fingerprint,
      keyId,
      validFrom,
      validUntil,
      environment: "PRODUCTION" as const
    };

  } catch {
    return deny();
  }
}

export function isV4CertificateChainEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return env.VERCEL_ENV === "production"
    ? env.HBCE_V4_PRODUCTION_CHAIN_ENABLED === "1" &&
      env.HBCE_V4_PRODUCTION_GATE01_ENABLED === "1" &&
      env.HBCE_GATE01_PREVIEW !== "1"
    : env.HBCE_GATE01_PREVIEW === "1";
}

export function resolveProductionGate01Authority(
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now()
) {
  function deny(): never {
    throw new Error(
      "PRODUCTION_GATE01_AUTHORITY_UNAVAILABLE"
    );
  }

  const trust = resolveProductionGateTrust(env, now);

  const custodyKeyId =
    env.HBCE_V4_PRODUCTION_CUSTODY_KEY_ID;

  const custodyKeyHex =
    env.HBCE_V4_PRODUCTION_CUSTODY_KEY;

  const signingPem =
    env.HBCE_V4_PRODUCTION_SIGNING_KEY
      ?.replace(/\\\\n/g, "\\n").trim();

  if (
    !custodyKeyId ||
    !/^HBCE-V4-PRODUCTION-CUSTODY-[A-Z0-9]{2,32}$/.test(
      custodyKeyId
    ) ||
    !custodyKeyHex ||
    !/^[0-9a-f]{64}$/.test(custodyKeyHex) ||
    Object.is(
      custodyKeyHex,
      env.HBCE_GATE01_CUSTODY_KEY
    ) ||
    !signingPem
  ) deny();

  try {
    const privateKey = createPrivateKey(signingPem);

    if (privateKey.asymmetricKeyType !== "ed25519") {
      deny();
    }

    const pin = createHash("sha256")
      .update(createPublicKey(privateKey).export({
        type: "spki",
        format: "der"
      }))
      .digest("hex");

    if (pin !== trust.fingerprint) deny();

    return {
      ...trust,
      privateKey,
      custodyKeyId,
      custodyKeyHex
    };

  } catch {
    return deny();
  }
}
