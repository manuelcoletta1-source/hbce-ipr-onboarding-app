# HBCE IPR V4 - Candidate credential contract

Status: DOCUMENTARY CANDIDATE
Release: HOLD
Revision: V4-027

## 1. Normative references

- HBCE-STRATEGY-2027-0001 V1.2 R3.
- HBCE-IPR-CERT-2027-0001 V0.2 R1.
- HBCE-CCL-2027-0001 V0.3 R2.
- CCL-EVIDENCE-1.1.
- Existing HBCE-IPR-RELEASE-v3.
- Existing HBCE-IPR-PAYLOAD-v3.

This document is a candidate mapping.
It does not replace the normative sources.

CERT-WP00 remains pending formal approval.
CERT-WP01 through CERT-WP04 are not authorized.

## 2. Qualified local baseline

Commit:
242b4f57c80ecd3d0dfc6dc34a0d8ca6cd5a9c66

V4-025:
403 application tests passed in 30 suites.

V4-026-R1:
7 laboratory tests, 7 SQL migrations
and 9 evidence markers verified.

Qualification result SHA-256:
867c0b8bc293f85754a33ea8f2d1628417451e43e0180c0c19755325fe86d28e

Synthetic evidence and storage only.
No production issuer qualification.

## 3. Existing component mapping

| Responsibility | Existing component |
|---|---|
| Contact source | lib/server/ipr-v4-contact-source.ts |
| Contact evidence | lib/server/ipr-v4-contact-evidence.ts |
| Private custody | lib/server/ipr-v4-contact-custody-service.ts |
| CCL source handoff | lib/server/ipr-v4-ccl-source-adapter.ts |
| Canonical preflight | lib/server/ipr-v4-issuance-preflight.ts |
| Canonical subject state | lib/onboarding-canonical-subject-state.ts |
| Canonical persistence | lib/server/neon-canonical-subject-state-repository.ts |
| Legacy release format | lib/ipr-certificate-chain.ts |
| Credential HOLD | lib/server/ipr-credential-release-hold.ts |

Reuse existing authoritative components.
No duplicate identity registry or evidence ledger.

## 4. Identity and credential separation

The following objects are distinct:

- IPR stable subject identity.
- Individual GENESIS source digest.
- IPR Card.
- Internal operational credential.
- CCL source_digest and record_digest.
- Human-AI pair source digest.
- Runtime session authorization.

Contact verification is not civil identity verification.

A contact source digest is not automatically
an individual GENESIS digest.

A pair digest is not an authentication grant.

Payment or commercial entitlement cannot
establish operational authority.

## 5. ONB-05 candidate issuance boundary

Prerequisites:

- Verified applicable onboarding requirements.
- Approved policy and evidence applicability.
- Server-owned subject and tenant binding.
- Stable canonical revision.
- Explicit human decision and valid mandate.
- Qualified issuer and authenticated trust.
- Verified source custody.
- Approved signature and time profiles.
- Applicable release authorization.

The existing V4 preflight checks source custody,
subject binding and canonical revision stability.

Other prerequisites are not established
by the current preflight.

The source is passed to the canonical CCL producer
only after all applicable prerequisites are met.

The operational credential references the
verified CCL record.

No alternative signature envelope is authorized.

## 6. CCL sequence

1. Exact source acquisition and custody.
2. Policy and authority verification.
3. Canonical CCL payload preparation.
4. Qualified signature.
5. Trusted time proof.
6. Independent verification.
7. Atomic append with predecessor checks.
8. Credential projection and controlled export.

Do not modify the closed CCL payload schema.

The canonical CCL profile and trust configuration
must be reconciled before implementation.

No local timestamp may substitute for
a required trusted time proof.

## 7. Persistence and concurrency

Reuse existing canonical persistence.

The current revision read checks do not
constitute atomic issuance.

Future authorized issuance must enforce
revision and predecessor conditions at commit.

Retry must reconcile uncertain outcomes.
No duplicate issuance or silent overwrite.

Existing legacy identities require migration
review rather than automatic replacement.

## 8. ONB-06 candidate verification boundary

ONB-06 verifies the operational credential
referenced by ONB-05.

It does not issue a second operational credential.

Check authenticated issuer trust,
record integrity, applicable policy,
subject and tenant binding,
validity, revocation and mandate.

Historical cryptographic verification is
distinct from current operational eligibility.

Preserve the existing V3 nine-phase contract
until explicit migration rules are approved.

Never map a V4 gate number directly to a
V3 certificate phase number.

Do not synthesize a V3 phase-9 result
from a V4 contact verification.

## 9. Remaining qualification gaps

| Gap | Status |
|---|---|
| Fiscal and civil verification | NOT QUALIFIED |
| Evidence applicability and retention | PENDING POLICY |
| Tenant authority binding | NOT QUALIFIED |
| GENESIS source schema | PENDING APPROVAL |
| Canonical CCL issuer | NOT QUALIFIED |
| Signature and trusted time profile | PENDING APPROVAL |
| Atomic issuance and recovery | NOT TESTED |
| Credential validity and revocation | NOT QUALIFIED |
| Independent verification | NOT QUALIFIED |
| V3/V4 credential migration | PENDING |
| Human-AI pair authorization | NOT QUALIFIED |
| Runtime authorization | HOLD |
| Commercial payments | HOLD |

## 10. Candidate acceptance plan

The following cases remain NOT RUN:

- Missing or invalid identity evidence is denied.
- Subject or tenant mismatch is denied.
- Missing, expired or revoked mandate is denied.
- Unqualified issuer or unavailable trust is denied.
- Invalid signature or time proof is denied.
- Stale revision cannot commit issuance.
- Uncertain outcome cannot duplicate issuance.
- Revocation blocks current credential use.
- Payment cannot authorize runtime access.
- Model replacement preserves authorized IPR lineage.
- Pair binding requires verified human and AI origins.

This is an acceptance plan, not a test result.

## 11. Operational boundary

No new endpoint, table, envelope or issuer
is authorized by this document.

CERT_WP00: PENDING
CORE_MODIFICATION: NOT_AUTHORIZED
CERTIFICATE_ISSUANCE: HOLD
PAYMENT_REAL: HOLD
D01: HOLD
WP01: HOLD
RELEASE: NOT_GRANTED
RUNTIME: OFF
EVT: NOT_ISSUED
OPC: NOT_ISSUED
