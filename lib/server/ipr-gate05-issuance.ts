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
  type SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import {
  verifyGate05Decision,
  type SignedGate05Decision
} from "./ipr-gate05-decision";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "./ipr-private-custody-atomic-sql";

import policy from "../ipr-gate05-policy.json";

function digest(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

export async function issueGate05Certificate(
  authority: OnboardingSessionAuthority,
  previous: SignedGateCertificate,
  requestId: string
) {
  const issuer = getGateIssuer();

  await requirePreviousGateCertificate(
    authority, 5, previous
  );

  const rows = await issuer.sql.query(`
    SELECT r.*, d.decision_id,
      d.operator_key_id,
      d.decision,
      d.identity_verified,
      d.identity_evidence_sha256,
      d.payload_sha256 AS decision_sha256,
      d.signature,
      d.decided_at
    FROM hbce_ipr_v4_gate05_requests r
    JOIN hbce_ipr_v4_gate05_decisions d
      ON d.request_id = r.request_id
    WHERE r.request_id = $1
      AND r.onboarding_id = $2
      AND r.subject_id = $3
      AND r.previous_payload_sha256 = $4
      AND r.policy_sha256 = $5
      AND r.policy_accepted = true
      AND d.decision = 'APPROVE'
      AND d.identity_verified = true
  `, [
    requestId,
    authority.onboardingId,
    authority.subjectId,
    previous.payloadSha256,
    policy.sourceManifestSha256
  ]);

  if (rows.length === 0) return null;

  if (rows.length !== 1) {
    throw new Error("DECISION_CONFLICT");
  }

  const r = rows[0]!;

  const decision: SignedGate05Decision = {
    payload: {
      protocol: "HBCE-IPR-HUMAN-DECISION-v1",
      decisionId: r.decision_id,
      requestId,
      onboardingId: authority.onboardingId,
      subjectId: authority.subjectId,
      operatorKeyId: r.operator_key_id,
      previousPayloadSha256:
        previous.payloadSha256,
      policySha256: r.policy_sha256,
      identityEvidenceSha256:
        r.identity_evidence_sha256,
      decision: "APPROVE",
      identityVerified: true,
      decidedAt: new Date(r.decided_at)
        .toISOString()
    },
    payloadSha256: r.decision_sha256,
    signature: r.signature
  };

  if (!verifyGate05Decision(decision, {
    requestId,
    onboardingId: authority.onboardingId,
    subjectId: authority.subjectId,
    previousPayloadSha256:
      previous.payloadSha256,
    policySha256:
      policy.sourceManifestSha256,
    requestedAt: new Date(r.requested_at)
      .toISOString()
  })) {
    throw new Error("HUMAN_AUTHORITY_INVALID");
  }

  const iprId = `IPR-${randomUUID()
    .replace(/-/g, "")
    .toUpperCase()}`;
  const cardId = `CARD-HBCE-${randomUUID()}`;
  const cardSerial = `HBCE-${randomUUID()}`;
  const issuedAt = new Date().toISOString();

  const iprHash = digest({
    profile: "HBCE-IPR-v4",
    iprId,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    decisionSha256: decision.payloadSha256,
    issuedAt
  });

  const cardHash = digest({
    profile: "HBCE-IPR-CARD-v4",
    cardId,
    cardSerial,
    iprId,
    iprHash,
    issuedAt
  });

  const evidenceSha256 = digest({
    profile: "HBCE-GATE05-EVIDENCE-v1",
    requestId,
    decisionSha256: decision.payloadSha256,
    previousPayloadSha256:
      previous.payloadSha256,
    policySha256:
      policy.sourceManifestSha256,
    iprId,
    iprHash,
    cardId,
    cardHash
  });

  const certificate = signGateCertificate({
    protocol: CERTIFICATE_PROFILE,
    certificateId: `cert_${randomUUID()}`,
    issuerKeyId: issuer.keyId,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    gate: 5,
    issuedAt,
    evidenceSha256,
    previousPayloadSha256:
      previous.payloadSha256
  }, issuer.privateKey);

  const p = certificate.payload;

  const result = await issuer.sql.transaction(
    txn => [
      txn.query(
        ATOMIC_LOCK_ONBOARDING_SQL,
        [authority.onboardingId, authority.subjectId]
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
        WITH authorized AS (
          SELECT o.onboarding_id, o.subject_id
          FROM hbce_onboardings o
          JOIN hbce_onboarding_sessions s
            ON s.onboarding_id = o.onboarding_id
            AND s.subject_id = o.subject_id
          JOIN hbce_ipr_v4_gate05_requests r
            ON r.onboarding_id = o.onboarding_id
            AND r.subject_id = o.subject_id
          JOIN hbce_ipr_v4_gate05_decisions d
            ON d.request_id = r.request_id
          WHERE s.session_id = $1
            AND o.onboarding_id = $2
            AND o.subject_id = $3
            AND o.revocation_state = 'clear'
            AND s.issued_state = 'CONTACT_VERIFIED'
            AND s.issued_at <= statement_timestamp()
            AND s.absolute_expires_at >
              statement_timestamp()
            AND r.request_id = $4
            AND r.previous_payload_sha256 = $5
            AND r.policy_accepted = true
            AND r.policy_sha256 = $6
            AND d.payload_sha256 = $7
            AND d.decision = 'APPROVE'
            AND d.identity_verified = true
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
              SELECT 1 FROM hbce_revocations v
              WHERE v.onboarding_id = o.onboarding_id
                AND v.subject_id = o.subject_id
                AND v.revocation_state <> 'clear'
            )
            AND NOT EXISTS (
              SELECT 1 FROM hbce_ipr_records i
              WHERE i.onboarding_id = o.onboarding_id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM hbce_ipr_v4_certificates c
              WHERE c.onboarding_id = o.onboarding_id
                AND c.gate_number = 5
            )
        ),
        ipr AS (
          INSERT INTO hbce_ipr_records (
            ipr_id, onboarding_id, subject_id,
            status, hash_reference,
            created_at, updated_at
          )
          SELECT $8, onboarding_id, subject_id,
            'verified', $9, $10, $10
          FROM authorized
          RETURNING *
        ),
        card AS (
          INSERT INTO hbce_ipr_cards (
            ipr_card_id, onboarding_id, ipr_id,
            subject_id, card_serial, status,
            payload_sha256, created_at, updated_at
          )
          SELECT $11, onboarding_id, ipr_id,
            subject_id, $12, 'issued',
            $13, $10, $10
          FROM ipr
          RETURNING *
        ),
        phase_cert AS (
          INSERT INTO hbce_ipr_v4_certificates (
            certificate_id, onboarding_id,
            subject_id, session_id,
            gate_number, issuer_key_id,
            evidence_sha256, payload_sha256,
            previous_payload_sha256,
            issuer_signature, issued_at
          )
          SELECT $14, onboarding_id,
            subject_id, $1, 5, $15,
            $16, $17, $5, $18, $10
          FROM card
          RETURNING *
        )
        INSERT INTO hbce_operational_certificates (
          certificate_id, onboarding_id,
          ipr_card_id, ipr_id, subject_id,
          card_serial, status, scope,
          payload_sha256, previous_payload_sha256,
          integrity_decision, integrity_checked_at,
          created_at, updated_at
        )
        SELECT c.certificate_id, i.onboarding_id,
          i.ipr_card_id, i.ipr_id, i.subject_id,
          i.card_serial, 'active', 'JOKER_C2_ACCESS',
          c.payload_sha256, $5,
          'VALID', $10, $10, $10
        FROM phase_cert c
        JOIN card i
          ON i.onboarding_id = c.onboarding_id
          AND i.subject_id = c.subject_id
        RETURNING certificate_id, payload_sha256
      `, [
        authority.sessionId,
        authority.onboardingId,
        authority.subjectId,
        requestId,
        previous.payloadSha256,
        policy.sourceManifestSha256,
        decision.payloadSha256,
        iprId,
        iprHash,
        issuedAt,
        cardId,
        cardSerial,
        cardHash,
        p.certificateId,
        p.issuerKeyId,
        p.evidenceSha256,
        certificate.payloadSha256,
        certificate.signature
      ])
    ],
    {
      isolationLevel: "ReadCommitted",
      readOnly: false
    }
  );

  if (
    result[2]?.length !== 1 ||
    result[2]?.[0]?.certificate_id !==
      p.certificateId ||
    result[2]?.[0]?.payload_sha256 !==
      certificate.payloadSha256
  ) {
    throw new Error("CERT05_ISSUANCE_UNCONFIRMED");
  }

  return {
    certificate,
    iprId,
    cardId,
    cardSerial,
    cardHash
  };
}
