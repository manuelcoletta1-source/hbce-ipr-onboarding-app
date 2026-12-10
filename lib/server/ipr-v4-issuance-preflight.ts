import "server-only";

import {
  ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION,
  type OnboardingCanonicalSubjectState,
  type OnboardingCanonicalSubjectStateRepository
} from "@/lib/onboarding-canonical-subject-state";

import {
  prepareIprV4CclSourceHandoff,
  type IprV4CclReadDependencies
} from "@/lib/server/ipr-v4-ccl-source-adapter";

type Authority =
  Parameters<typeof prepareIprV4CclSourceHandoff>[0];

export type IprV4IssuancePreflightDependencies = {
  canonical: Pick<
    OnboardingCanonicalSubjectStateRepository,
    "getByOnboardingId"
  >;
  custody: IprV4CclReadDependencies;
};

function hold(): never {
  throw new Error(
    "IPR_V4_ISSUANCE_PREFLIGHT_HOLD"
  );
}

function checkCanonical(
  state: OnboardingCanonicalSubjectState | null,
  authority: Authority
) {
  if (
    !state ||
    state.version !==
      ONBOARDING_CANONICAL_SUBJECT_STATE_VERSION ||
    state.subjectId !== authority.subjectId ||
    state.onboardingId !== authority.onboardingId ||
    !Number.isSafeInteger(state.revision) ||
    state.revision < 0 ||
    state.revocationState !== "clear"
  ) {
    return hold();
  }

  // Existing identity or legacy certificate
  // records require explicit reconciliation.
  // Never create a competing identity.

  if (
    state.ipr !== null ||
    state.iprCard !== null ||
    state.operationalCertificate !== null ||
    state.latestPhase !== null
  ) {
    return hold();
  }

  return {
    revision: state.revision,
    updatedAt: state.updatedAt
  };
}

/**
 * Internal preparation of an issuance source.
 *
 * Requires freshly authenticated server authority
 * and trusted server-owned dependencies.
 *
 * Does not authorize issuance, consume a mandate,
 * sign a credential or modify canonical state.
 *
 * No public HTTP route may expose this result.
 */
export async function prepareIprV4IssuancePreflight(
  authority: Authority,
  dependencies: IprV4IssuancePreflightDependencies
) {
  try {
    if (
      authority.issuedState !== "CONTACT_VERIFIED"
    ) {
      return hold();
    }

    const initial = checkCanonical(
      await dependencies.canonical
        .getByOnboardingId(authority.onboardingId),
      authority
    );

    const handoff =
      await prepareIprV4CclSourceHandoff(
        authority,
        dependencies.custody
      );

    const current = checkCanonical(
      await dependencies.canonical
        .getByOnboardingId(authority.onboardingId),
      authority
    );

    if (
      current.revision !== initial.revision ||
      current.updatedAt !== initial.updatedAt
    ) {
      return hold();
    }

    return {
      schema: "HBCE-IPR-V4-ISSUANCE-PREFLIGHT-1",

      strategy_reference:
        "HBCE-STRATEGY-2027-0001-V1.2-R3",

      predecessor_protocol:
        "HBCE-IPR-RELEASE-v3",

      ccl_contract:
        "CCL-EVIDENCE-1.1",

      status: "SOURCE_REVIEW_READY",

      canonical_revision: current.revision,

      source_digest: handoff.source_digest,

      subject_binding_checked: true,
      source_custody_checked: true,

      release_contract_reconciled: false,
      tenant_authority_verified: false,
      identity_verified: false,
      operator_approval_verified: false,
      mandate_verified: false,
      issuer_qualified: false,
      trusted_time_verified: false,
      issuance_authorized: false,
      ccl_record_issued: false,
      certificate_issued: false,
      runtime_access_authorized: false,

      decision: "HOLD"
    } as const;

  } catch {
    return hold();
  }
}
