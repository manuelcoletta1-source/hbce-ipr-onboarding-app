import "server-only";

import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

import type {
  RecoveryPayload
} from "./ipr-recovery-crypto";

export function deriveRecoveryContactDigest(
  contact: string,
  channel: "EMAIL" | "PHONE",
  binding: {
    subjectId: string;
    onboardingId: string;
    lookupKeyId: string;
  }
): string {

  const key =
    process.env.HBCE_CONTACT_LOOKUP_KEY;

  const keyId =
    process.env.HBCE_CONTACT_LOOKUP_KEY_ID;

  if (
    !key ||
    !/^[0-9a-f]{64}$/.test(key) ||
    !keyId ||
    keyId !== binding.lookupKeyId
  ) {
    throw new Error(
      "RECOVERY_LOOKUP_KEY_UNAVAILABLE"
    );
  }

  if (
    typeof contact !== "string" ||
    contact !== contact.trim() ||
    !contact ||
    contact.length > 254 ||
    /[\u0000-\u001f\u007f]/.test(contact)
  ) {
    throw new Error("RECOVERY_CONTACT_INVALID");
  }

  if (
    channel !== "EMAIL" &&
    channel !== "PHONE"
  ) {
    throw new Error("RECOVERY_CHANNEL_INVALID");
  }

  if (
    channel === "EMAIL" &&
    (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ||
      contact !== contact.toLowerCase()
    )
  ) {
    throw new Error("RECOVERY_EMAIL_INVALID");
  }

  if (
    channel === "PHONE" &&
    !/^\+[1-9]\d{7,14}$/.test(contact)
  ) {
    throw new Error("RECOVERY_PHONE_INVALID");
  }

  for (const id of [
    binding.subjectId,
    binding.onboardingId,
    binding.lookupKeyId
  ]) {
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(id)
    ) {
      throw new Error("RECOVERY_BINDING_INVALID");
    }
  }

  const secret = Buffer.from(key, "hex");

  try {
    return createHmac("sha256", secret)
      .update(
        stableStringify({
          domain: "HBCE-CONTACT-LOOKUP-v1",
          lookupKeyId: keyId,
          channel,
          subjectId: binding.subjectId,
          onboardingId: binding.onboardingId,
          contact
        }),
        "utf8"
      )
      .digest("hex");

  } finally {
    secret.fill(0);
  }
}

export function matchesRecoveryContact(
  payload: RecoveryPayload,
  channel: "EMAIL" | "PHONE",
  contact: string
): boolean {

  try {
    const expected =
      channel === "EMAIL"
        ? payload.expectedEmailDigest
        : payload.expectedPhoneDigest;

    if (!/^[0-9a-f]{64}$/.test(expected)) {
      return false;
    }

    const actual =
      deriveRecoveryContactDigest(
        contact,
        channel,
        payload
      );

    return timingSafeEqual(
      Buffer.from(actual, "hex"),
      Buffer.from(expected, "hex")
    );

  } catch {
    return false;
  }
}
