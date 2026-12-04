import "server-only";

import {
  createHash,
  timingSafeEqual
} from "node:crypto";

export function verifyAdminReadAuthority(
  credential: unknown
): boolean {
  const url =
    process.env.HBCE_GATE01_LAB_DATABASE_URL;

  if (
    process.env.HBCE_GATE01_PREVIEW !== "1" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.HBCE_ADMIN_READ_ENABLED !== "1" ||
    !url ||
    url !== process.env.DATABASE_URL
  ) {
    return false;
  }

  try {
    if (
      new URL(url).hostname !==
        "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech"
    ) {
      return false;
    }

    const expected =
      process.env.HBCE_ADMIN_READ_TOKEN_SHA256;

    if (
      !expected ||
      !/^[0-9a-f]{64}$/.test(expected) ||
      typeof credential !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(credential) ||
      Buffer.from(credential, "base64url")
        .toString("base64url") !== credential
    ) {
      return false;
    }

    const actual = createHash("sha256")
      .update(credential, "utf8")
      .digest();

    return timingSafeEqual(
      actual,
      Buffer.from(expected, "hex")
    );

  } catch {
    return false;
  }
}
