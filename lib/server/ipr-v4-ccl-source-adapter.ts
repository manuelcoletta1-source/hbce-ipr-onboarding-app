import "server-only";

import {
  buildIprV4ContactSource
} from "@/lib/server/ipr-v4-contact-source";

import {
  verifyIprV4ContactCustody
} from "@/lib/server/ipr-v4-contact-custody";

import type {
  IprV4CustodyDependencies
} from "@/lib/server/ipr-v4-contact-custody-service";

import {
  IPR_V4_PROFILE
} from "@/lib/ipr-v4-profile";

type Authority =
  Parameters<typeof buildIprV4ContactSource>[0];

export type IprV4CclReadDependencies = Pick<
  IprV4CustodyDependencies,
  "readEvidence" | "find" | "readBlob"
>;

export const IPR_V4_CCL_REFERENCE =
  "HBCE-CCL-2027-0001-V0.3-R2-CANDIDATE";

export const IPR_V4_STRATEGY_REFERENCE =
  "HBCE-STRATEGY-2027-0001-V1.1-R2-G3";

function hold(): never {
  throw new Error("IPR_V4_CCL_SOURCE_HOLD");
}

/**
 * Internal source handoff only.
 *
 * Requires freshly authenticated server authority
 * and trusted storage dependencies.
 *
 * This is not a CCL-EVIDENCE-1.1 record.
 * This function does not issue certificates,
 * construct mandates or grant runtime access.
 *
 * Never expose the result through a public route.
 */
export async function prepareIprV4CclSourceHandoff(
  authority: Authority,
  dependencies: IprV4CclReadDependencies
) {
  try {
    if (
      authority.issuedState !== "CONTACT_VERIFIED"
    ) {
      return hold();
    }

    const evidence =
      await dependencies.readEvidence(authority);

    if (!evidence) return hold();

    const source =
      buildIprV4ContactSource(
        authority,
        evidence
      );

    if (!source) return hold();

    const digest = source.source_digest;

    if (
      digest.algorithm !== "SHA-256" ||
      !/^[a-f0-9]{64}$/.test(digest.value)
    ) {
      return hold();
    }

    const pathname =
      "hbce-private/ipr-v4-contact-source/" +
      digest.value + ".json";

    const artifact =
      await dependencies.find(
        pathname,
        authority.subjectId,
        authority.onboardingId
      );

    if (
      !artifact ||
      artifact.blobReference !== pathname ||
      artifact.artifactId !==
        "artifact_v4_" + digest.value
    ) {
      return hold();
    }

    const bytes =
      await dependencies.readBlob(pathname);

    if (
      !bytes ||
      bytes.byteLength < 1 ||
      bytes.byteLength > 4096
    ) {
      return hold();
    }

    const stored = Buffer.from(bytes);

    if (
      !verifyIprV4ContactCustody(
        authority,
        evidence,
        artifact,
        stored
      )
    ) {
      return hold();
    }

    // Recheck the source after storage access.
    const current =
      await dependencies.readEvidence(authority);

    if (!current) return hold();

    const currentSource =
      buildIprV4ContactSource(
        authority,
        current
      );

    if (
      !currentSource ||
      currentSource.source_digest.value !==
        digest.value ||
      !Buffer.from(currentSource.bytes)
        .equals(stored) ||
      !verifyIprV4ContactCustody(
        authority,
        current,
        artifact,
        stored
      )
    ) {
      return hold();
    }

    return {
      schema:
        "HBCE-IPR-V4-CCL-SOURCE-HANDOFF-1",

      profile: IPR_V4_PROFILE,
      gate: 1,

      ccl_reference:
        IPR_V4_CCL_REFERENCE,

      strategy_reference:
        IPR_V4_STRATEGY_REFERENCE,

      source_digest: {
        algorithm: "SHA-256",
        value: digest.value
      },

      source_artifact_id:
        artifact.artifactId,

      source_kind:
        "IPR_V4_CONTACT_SOURCE",

      source_custody_checked: true,

      status:
        "SOURCE_HANDOFF_PREPARED",

      // No IPR, tenant or mandate is invented
      // from successful OTP verification.
      authority_binding_verified: false,
      issuer_configured: false,
      trusted_time_verified: false,
      ccl_record_issued: false,
      certificate_issued: false,
      runtime_access_authorized: false,

      decision: "HOLD"
    } as const;

  } catch {
    return hold();
  }
}
