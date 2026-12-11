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
  verifyGateCertificate
} from "./ipr-6gate-certificate-crypto";

import type {
  SignedGateCertificate
} from "./ipr-6gate-certificate-crypto";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "./ipr-private-custody-atomic-sql";

export async function issueGate04Certificate(
  authority: OnboardingSessionAuthority,
  previous: SignedGateCertificate,
  acquisitionId: string
) {
  const issuer = getGateIssuer();

  await requirePreviousGateCertificate(
    authority, 4, previous
  );

  const sql = issuer.sql;
  const production = issuer.environment === "PRODUCTION";
  const photoProfile = production
    ? "HBCE-PHOTO3-v2.0"
    : "HBCE-PHOTO3-v1.0";

  const evidenceQuery = `
    SELECT
      l.pose,
      a.artifact_id,
      a.sha256,
      i.custody_key_id,
      i.original_mime_type
    FROM hbce_photo3_acquisitions b
    JOIN hbce_photo3_acquisition_artifacts l
      ON l.acquisition_id = b.acquisition_id
      AND l.onboarding_id = b.onboarding_id
      AND l.subject_id = b.subject_id
    JOIN hbce_photo3_upload_intents i
      ON i.acquisition_id = l.acquisition_id
      AND i.onboarding_id = l.onboarding_id
      AND i.subject_id = l.subject_id
      AND i.pose = l.pose
      AND i.artifact_id = l.artifact_id
    JOIN hbce_private_artifacts a
      ON a.artifact_id = i.artifact_id
      AND a.onboarding_id = i.onboarding_id
      AND a.subject_id = i.subject_id
      AND a.blob_reference = i.blob_reference
      AND a.sha256 = i.sha256
      AND a.mime_type = i.mime_type
      AND a.size_bytes = i.size_bytes
    WHERE b.acquisition_id = $1
      AND b.onboarding_id = $2
      AND b.subject_id = $3
      AND b.status = 'COMPLETE'
      AND b.consent = true
      AND a.artifact_kind = 'PHOTO_EVIDENCE'
      AND b.protocol_version = $4
      AND (
        ($4 = 'HBCE-PHOTO3-v1.0'
          AND i.mime_type IN ('image/jpeg','image/png'))
        OR
        ($4 = 'HBCE-PHOTO3-v2.0'
          AND i.mime_type = 'application/octet-stream'
          AND i.custody_key_id = $5)
      )
    ORDER BY l.pose
  `;

  const evidence = await sql.query(
    evidenceQuery,
    [
      acquisitionId,
      authority.onboardingId,
      authority.subjectId,
      photoProfile,
      issuer.environment === "PRODUCTION"
        ? issuer.custodyKeyId
        : null
    ]
  );

  if (
    evidence.length !== 3 ||
    evidence.map(r => r.pose).join(",") !==
      "FRONT,LEFT,RIGHT" ||
    new Set(evidence.map(r => r.sha256)).size !== 3 ||
    evidence.some(r =>
      typeof r.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(r.sha256)
    )
  ) {
    throw new Error("PHOTO3_EVIDENCE_INVALID");
  }

  const evidenceSha256 = createHash("sha256")
    .update(JSON.stringify({
      profile: production
        ? "HBCE-PHOTO3-EVIDENCE-v2"
        : "HBCE-PHOTO3-EVIDENCE-v1",
      acquisitionId,
      previousPayloadSha256:
        previous.payloadSha256,
      artifacts: evidence.map(r => ({
        pose: r.pose,
        artifactId: r.artifact_id,
        sha256: r.sha256,
        ...(production ? {
          custodyKeyId: r.custody_key_id,
          originalMimeType: r.original_mime_type
        } : {})
      }))
    }))
    .digest("hex");

  const certificate = signGateCertificate({
    protocol: CERTIFICATE_PROFILE,
    certificateId: `cert_${randomUUID()}`,
    issuerKeyId: issuer.keyId,
    subjectId: authority.subjectId,
    onboardingId: authority.onboardingId,
    gate: 4,
    issuedAt: new Date().toISOString(),
    evidenceSha256,
    previousPayloadSha256:
      previous.payloadSha256
  }, issuer.privateKey);

  const p = certificate.payload;

  const result = await sql.transaction(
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
        SELECT $4,$2,$3,$1,4,$5,$6,$7,$8,$9,$10
        FROM hbce_onboarding_sessions s
        JOIN hbce_onboardings o
          ON o.onboarding_id = s.onboarding_id
          AND o.subject_id = s.subject_id
        WHERE s.session_id = $1
          AND s.onboarding_id = $2
          AND s.subject_id = $3
          AND s.issued_state = 'CONTACT_VERIFIED'
          AND s.issued_at <= statement_timestamp()
          AND s.absolute_expires_at >
            statement_timestamp()
          AND o.revocation_state = 'clear'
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
          AND EXISTS (
            SELECT 1
            FROM hbce_ipr_v4_certificates c
            WHERE c.onboarding_id = $2
              AND c.subject_id = $3
              AND c.gate_number = 3
              AND c.payload_sha256 = $8
          )
          AND EXISTS (
            SELECT 1
            FROM hbce_photo3_acquisitions b
            WHERE b.acquisition_id = $11
              AND b.onboarding_id = $2
              AND b.subject_id = $3
              AND b.status = 'COMPLETE'
          )
        RETURNING certificate_id, payload_sha256
      `, [
        authority.sessionId,
        authority.onboardingId,
        authority.subjectId,
        p.certificateId,
        p.issuerKeyId,
        p.evidenceSha256,
        certificate.payloadSha256,
        p.previousPayloadSha256,
        certificate.signature,
        p.issuedAt,
        acquisitionId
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
      certificate.payloadSha256 ||
    !verifyGateCertificate(
      certificate,
      issuer.publicKey,
      {
        subjectId: authority.subjectId,
        onboardingId: authority.onboardingId,
        issuerKeyId: issuer.keyId,
        gate: 4,
        previousPayloadSha256:
          previous.payloadSha256
      }
    )
  ) {
    throw new Error("CERT04_ISSUANCE_UNCONFIRMED");
  }

  return certificate;
}
