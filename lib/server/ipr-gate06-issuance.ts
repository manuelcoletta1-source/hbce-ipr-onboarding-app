import "server-only";

import {
  createHash,
  randomUUID
} from "node:crypto";

import {
  getGateIssuer,
  requirePreviousGateCertificate
} from "./ipr-6gate-predecessor";

import {
  CERTIFICATE_PROFILE,
  signGateCertificate,
  verifyGateCertificate,
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import {
  signIospaceHandoff
} from "../ipr-iospace-crypto";

import {
  IOSPACE_PROTOCOL,
  IOSPACE_POLICY,
  MATRIX_SIX_FRAMEWORKS
} from "../ipr-iospace-contract";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "./ipr-private-custody-atomic-sql";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

export async function issueGate06(
  authority: OnboardingSessionAuthority,
  input: unknown
) {
  const issuer = getGateIssuer();

  const previous =
    await requirePreviousGateCertificate(
      authority,
      6,
      input
    );

  const rows = await issuer.sql.query(`
    SELECT
      i.ipr_id,
      i.hash_reference,
      card.ipr_card_id,
      card.payload_sha256 AS card_sha256
    FROM hbce_operational_certificates oc
    JOIN hbce_ipr_records i
      ON i.ipr_id = oc.ipr_id
      AND i.subject_id = oc.subject_id
      AND i.onboarding_id = oc.onboarding_id
    JOIN hbce_ipr_cards card
      ON card.ipr_card_id = oc.ipr_card_id
      AND card.ipr_id = i.ipr_id
      AND card.subject_id = i.subject_id
      AND card.onboarding_id = i.onboarding_id
    WHERE oc.onboarding_id = $1
      AND oc.subject_id = $2
      AND oc.certificate_id = $3
      AND oc.payload_sha256 = $4
      AND oc.status = 'active'
      AND oc.scope = 'JOKER_C2_ACCESS'
      AND i.status = 'verified'
      AND card.status = 'issued'
      AND NOT EXISTS (
        SELECT 1
        FROM hbce_revocations v
        WHERE v.onboarding_id = oc.onboarding_id
          AND v.subject_id = oc.subject_id
          AND v.revocation_state <> 'clear'
      )
  `, [
    authority.onboardingId,
    authority.subjectId,
    previous.payload.certificateId,
    previous.payloadSha256
  ]);

  if (rows.length !== 1) {
    throw new Error("GATE06_AUTHORITY_INVALID");
  }

  const account = rows[0]!;

  const existing = await issuer.sql.query(`
    SELECT *
    FROM hbce_ipr_v4_certificates
    WHERE onboarding_id = $1
      AND subject_id = $2
      AND gate_number = 6
  `, [
    authority.onboardingId,
    authority.subjectId
  ]);

  if (existing.length > 1) {
    throw new Error("CERT06_CONFLICT");
  }

  const evidenceSha256 = createHash("sha256")
    .update(JSON.stringify({
      profile: "HBCE-IOSPACE-EVIDENCE-v1",
      humanIpr: account.ipr_id,
      iprHash: account.hash_reference,
      cardId: account.ipr_card_id,
      cardHash: account.card_sha256,
      previousPayloadSha256:
        previous.payloadSha256,
      frameworks: MATRIX_SIX_FRAMEWORKS,
      audience: IOSPACE_POLICY.audience,
      scope: IOSPACE_POLICY.scope
    }))
    .digest("hex");

  const issuedAt = new Date().toISOString();

  let certificate: SignedGateCertificate;

  if (existing.length === 1) {
    const row = existing[0]!;

    certificate = {
      payload: {
        protocol: CERTIFICATE_PROFILE,
        certificateId: row.certificate_id,
        issuerKeyId: row.issuer_key_id,
        subjectId: row.subject_id,
        onboardingId: row.onboarding_id,
        gate: 6,
        issuedAt:
          new Date(row.issued_at).toISOString(),
        evidenceSha256: row.evidence_sha256,
        previousPayloadSha256:
          row.previous_payload_sha256
      },
      payloadSha256: row.payload_sha256,
      signature: row.issuer_signature
    };

    if (
      certificate.payload.evidenceSha256 !==
        evidenceSha256 ||
      Date.parse(certificate.payload.issuedAt) >
        Date.parse(issuedAt) ||
      !verifyGateCertificate(
        certificate,
        issuer.publicKey,
        {
          subjectId: authority.subjectId,
          onboardingId: authority.onboardingId,
          issuerKeyId: issuer.keyId,
          gate: 6,
          previousPayloadSha256:
            previous.payloadSha256
        }
      )
    ) {
      throw new Error("CERT06_RECOVERY_INVALID");
    }

  } else {

    certificate = signGateCertificate({
      protocol: CERTIFICATE_PROFILE,
      certificateId: `cert_${randomUUID()}`,
      issuerKeyId: issuer.keyId,
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      gate: 6,
      issuedAt,
      evidenceSha256,
      previousPayloadSha256:
        previous.payloadSha256
    }, issuer.privateKey);

  }

  const handoff = signIospaceHandoff({
    protocol: IOSPACE_PROTOCOL,
    handoffId: `iospace_${randomUUID()}`,
    humanIpr: account.ipr_id,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    certificate05Id:
      previous.payload.certificateId,
    certificate05Sha256:
      previous.payloadSha256,
    certificate06Id:
      certificate.payload.certificateId,
    certificate06Sha256:
      certificate.payloadSha256,
    runtimeIpr: IOSPACE_POLICY.runtimeIpr,
    audience: IOSPACE_POLICY.audience,
    scope: IOSPACE_POLICY.scope,
    issuedAt,
    expiresAt: new Date(
      Date.parse(issuedAt) +
      IOSPACE_POLICY.handoffTtlSeconds * 1000
    ).toISOString(),
    frameworks: MATRIX_SIX_FRAMEWORKS,
    legalCertification: false
  }, issuer.keyId, issuer.privateKey);

  const p = certificate.payload;

  const result = await issuer.sql.transaction(
    txn => [
      txn.query(
        ATOMIC_LOCK_ONBOARDING_SQL,
        [
          authority.onboardingId,
          authority.subjectId
        ]
      ),

      txn.query(
        ATOMIC_LOCK_SESSION_SQL,
        [
          authority.sessionId,
          authority.onboardingId,
          authority.subjectId
        ]
      ),

      txn.query(`
        INSERT INTO hbce_ipr_v4_certificates (
          certificate_id,
          onboarding_id,
          subject_id,
          session_id,
          gate_number,
          issuer_key_id,
          evidence_sha256,
          payload_sha256,
          previous_payload_sha256,
          issuer_signature,
          issued_at
        )
        SELECT
          $4,$2,$3,$1,6,$5,$6,$7,$8,$9,$10
        FROM hbce_onboarding_sessions s
        JOIN hbce_onboardings o
          ON o.onboarding_id = s.onboarding_id
          AND o.subject_id = s.subject_id
        WHERE s.session_id = $1
          AND s.onboarding_id = $2
          AND s.subject_id = $3
          AND o.revocation_state = 'clear'
          AND s.issued_state = 'CONTACT_VERIFIED'
          AND s.issued_at <= statement_timestamp()
          AND s.absolute_expires_at >
            statement_timestamp()
          AND NOT EXISTS (
            SELECT 1
            FROM hbce_onboarding_session_events e
            WHERE e.session_id = s.session_id
              AND (
                e.event_type IN (
                  'SESSION_ROTATED',
                  'SESSION_REVOKED',
                  'SESSION_EXPIRED'
                )
                OR e.occurred_at >
                  statement_timestamp()
              )
          )
          AND COALESCE(
            (
              SELECT max(e.occurred_at)
              FROM hbce_onboarding_session_events e
              WHERE e.session_id = s.session_id
                AND e.event_type = 'SESSION_ACTIVITY'
            ),
            s.issued_at
          ) + interval '1800 seconds' >
            statement_timestamp()
          AND NOT EXISTS (
            SELECT 1
            FROM hbce_ipr_v4_certificates c
            WHERE c.onboarding_id = $2
              AND c.gate_number = 6
          )
      `, [
        authority.sessionId,
        authority.onboardingId,
        authority.subjectId,
        p.certificateId,
        p.issuerKeyId,
        p.evidenceSha256,
        certificate.payloadSha256,
        previous.payloadSha256,
        certificate.signature,
        p.issuedAt
      ]),

      txn.query(`
        INSERT INTO hbce_ipr_v4_iospace_handoffs (
          handoff_id,
          onboarding_id,
          subject_id,
          human_ipr,
          certificate05_sha256,
          certificate06_sha256,
          issuer_key_id,
          payload_sha256,
          issuer_signature,
          issued_at,
          expires_at
        )
        SELECT
          $4,$2,$3,$5,$6,$7,$8,$9,$10,$11,$12
        FROM hbce_onboarding_sessions s
        JOIN hbce_onboardings o
          ON o.onboarding_id = s.onboarding_id
          AND o.subject_id = s.subject_id
        WHERE s.session_id = $1
          AND s.onboarding_id = $2
          AND s.subject_id = $3
          AND s.issued_state = 'CONTACT_VERIFIED'
          AND o.revocation_state = 'clear'
          AND s.issued_at <= statement_timestamp()
          AND s.absolute_expires_at >
            statement_timestamp()
          AND NOT EXISTS (
            SELECT 1
            FROM hbce_onboarding_session_events e
            WHERE e.session_id = s.session_id
              AND (
                e.event_type IN (
                  'SESSION_ROTATED',
                  'SESSION_REVOKED',
                  'SESSION_EXPIRED'
                )
                OR e.occurred_at >
                  statement_timestamp()
              )
          )
          AND COALESCE(
            (
              SELECT max(e.occurred_at)
              FROM hbce_onboarding_session_events e
              WHERE e.session_id = s.session_id
                AND e.event_type = 'SESSION_ACTIVITY'
            ),
            s.issued_at
          ) + interval '1800 seconds' >
            statement_timestamp()
        RETURNING handoff_id, payload_sha256
      `, [
        authority.sessionId,
        authority.onboardingId,
        authority.subjectId,
        handoff.payload.handoffId,
        account.ipr_id,
        previous.payloadSha256,
        certificate.payloadSha256,
        issuer.keyId,
        handoff.payloadSha256,
        handoff.signature,
        handoff.payload.issuedAt,
        handoff.payload.expiresAt
      ])
    ],
    {
      isolationLevel: "ReadCommitted",
      readOnly: false
    }
  );

  if (
    result[3]?.length !== 1 ||
    result[3]?.[0]?.handoff_id !==
      handoff.payload.handoffId ||
    result[3]?.[0]?.payload_sha256 !==
      handoff.payloadSha256
  ) {
    throw new Error("IOSPACE_ISSUANCE_UNCONFIRMED");
  }

  return {
    certificate,
    handoff,
    humanIpr: account.ipr_id,
    runtimeAccessGranted: false,
    legalCertification: false
  };
}
