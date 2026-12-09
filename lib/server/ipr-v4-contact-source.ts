import "server-only";

import { createHash } from "node:crypto";

import { IPR_V4_PROFILE } from "@/lib/ipr-v4-profile";

import type {
  OnboardingSessionAuthority
} from "@/lib/server/onboarding-session-authority";

import type {
  IprV4ContactEvidence
} from "@/lib/server/ipr-v4-contact-evidence";

/**
 * Private source artifact for future CCL ingestion.
 *
 * Not a CCL envelope, signature, certificate,
 * time proof or authorization.
 */

export const IPR_V4_CONTACT_SOURCE_SCHEMA =
  "HBCE-IPR-V4-CONTACT-SOURCE-1" as const;

export type IprV4ContactSource = {
  bytes: Buffer;
  source_digest: {
    algorithm: "SHA-256";
    value: string;
  };
};

function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

function validHash(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{64}$/.test(value)
  );
}

function digestRef(value: string) {
  return {
    algorithm: "SHA-256" as const,
    value
  };
}

export function buildIprV4ContactSource(
  authority: OnboardingSessionAuthority,
  evidence: IprV4ContactEvidence
): IprV4ContactSource | null {

  if (
    authority.issuedState !== "CONTACT_VERIFIED" ||
    !validId(authority.subjectId) ||
    !validId(authority.onboardingId) ||
    !validId(authority.sessionId)
  ) {
    return null;
  }

  const hashes = [
    evidence.emailEventHash,
    evidence.phoneEventHash,
    evidence.contactEventHash,
    evidence.rotationEventHash,
    evidence.genesisEventHash
  ];

  if (
    !hashes.every(validHash) ||
    new Set(hashes).size !== 5
  ) {
    return null;
  }

  // Versioned fixed serialization order.
  // This is the source byte format, not JCS.

  const source = {
    schema: IPR_V4_CONTACT_SOURCE_SCHEMA,
    profile: IPR_V4_PROFILE,
    gate: 1,

    binding: {
      subject_id: authority.subjectId,
      onboarding_id: authority.onboardingId,
      session_id: authority.sessionId
    },

    events: {
      email: digestRef(evidence.emailEventHash),
      phone: digestRef(evidence.phoneEventHash),
      contact: digestRef(evidence.contactEventHash),
      rotation: digestRef(evidence.rotationEventHash),
      genesis: digestRef(evidence.genesisEventHash)
    }
  };

  const bytes = Buffer.from(
    JSON.stringify(source),
    "utf8"
  );

  return {
    bytes,
    source_digest: {
      algorithm: "SHA-256",
      value: createHash("sha256")
        .update(bytes)
        .digest("hex")
    }
  };
}
