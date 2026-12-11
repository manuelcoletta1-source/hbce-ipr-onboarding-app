import "server-only";

import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";

import {
  isV4CertificateChainEnabled,
  resolveProductionGate01Authority
} from "./ipr-production-gate01-authority";

import { getGateIssuer } from "./ipr-6gate-predecessor";

import {
  issueGate01Certificate
} from "./ipr-gate01-issuance";

import {
  sealGate01Registration
} from "./ipr-gate01-envelope";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "./ipr-private-custody-atomic-sql";

export async function issueGate01WithNeon(
  authority: OnboardingSessionAuthority,
  input: unknown
) {
  if (
    process.env.VERCEL_ENV === "production" &&
    !isV4CertificateChainEnabled()
  ) {
    throw new Error("PRODUCTION_CHAIN_HOLD");
  }

  const production =
    process.env.VERCEL_ENV === "production"
      ? resolveProductionGate01Authority()
      : null;

  const issuer = production
    ? {
        ...production,
        sql: neon(production.databaseUrl)
      }
    : getGateIssuer();

  const {
    sql,
    privateKey,
    publicKey,
    keyId: issuerKeyId
  } = issuer;

  const custodyHex =
    production?.custodyKeyHex ??
    process.env.HBCE_GATE01_CUSTODY_KEY;

  if (
    !custodyHex ||
    !/^[0-9a-f]{64}$/.test(custodyHex)
  ) {
    throw new Error("GATE01_CUSTODY_KEY_UNAVAILABLE");
  }

  const custodyKey = Buffer.from(
    custodyHex, "hex"
  );

  const custodyKeyId =
    production?.custodyKeyId ??
    "HBCE-V4-PREVIEW-CUSTODY-01";

  try {
    return await issueGate01Certificate(
      authority,
      input,
      {
        async resolveIssuer() {
          return {
            keyId: issuerKeyId,
            privateKey,
            publicKey
          };
        },

        async commitRegistrationAndCertificate({
          authority: a,
          registration,
          buildCertificate
        }) {
          const registrationId =
            `reg_${randomUUID()}`;

          const envelope = sealGate01Registration(
            registration,
            {
              registrationId,
              subjectId: a.subjectId,
              onboardingId: a.onboardingId,
              sessionId: a.sessionId,
              keyId: custodyKeyId
            },
            custodyKey
          );

          const certificate = buildCertificate(
            envelope.evidenceSha256
          );

          const p = certificate.payload;

          const results = await sql.transaction(
            txn => [
              txn.query(
                ATOMIC_LOCK_ONBOARDING_SQL,
                [a.onboardingId, a.subjectId]
              ),

              txn.query(
                ATOMIC_LOCK_SESSION_SQL,
                [
                  a.sessionId,
                  a.onboardingId,
                  a.subjectId
                ]
              ),

              txn.query(`
                INSERT INTO hbce_ipr_v4_registrations (
                  registration_id,
                  onboarding_id,
                  subject_id,
                  session_id,
                  certificate_id,
                  key_id,
                  nonce,
                  ciphertext,
                  auth_tag,
                  evidence_sha256
                )
                SELECT
                  $4,$2,$3,$1,$5,$6,
                  $7,$8,$9,$10
                FROM hbce_onboarding_sessions s
                JOIN hbce_onboardings o
                  ON o.onboarding_id =
                    s.onboarding_id
                 AND o.subject_id = s.subject_id
                WHERE s.session_id = $1
                  AND s.onboarding_id = $2
                  AND s.subject_id = $3
                  AND s.issued_state =
                    'CONTACT_VERIFIED'
                  AND o.revocation_state = 'clear'
                  AND s.issued_at <=
                    statement_timestamp()
                  AND s.absolute_expires_at >
                    statement_timestamp()
                  AND EXISTS (
                    SELECT 1
                    FROM
                      hbce_onboarding_session_events e
                    WHERE e.session_id = s.session_id
                      AND e.event_seq = 0
                      AND e.event_type =
                        'SESSION_CREATED'
                  )
                  AND NOT EXISTS (
                    SELECT 1
                    FROM
                      hbce_onboarding_session_events e
                    WHERE e.session_id = s.session_id
                      AND (
                        e.event_type IN (
                          'SESSION_REVOKED',
                          'SESSION_ROTATED',
                          'SESSION_EXPIRED'
                        )
                        OR e.occurred_at >
                          statement_timestamp()
                      )
                  )
                  AND COALESCE(
                    (
                      SELECT max(e.occurred_at)
                      FROM
                        hbce_onboarding_session_events e
                      WHERE e.session_id = s.session_id
                        AND e.event_type =
                          'SESSION_ACTIVITY'
                    ),
                    s.issued_at
                  ) + interval '1800 seconds' >
                    statement_timestamp()
                ON CONFLICT DO NOTHING
                RETURNING registration_id
              `, [
                a.sessionId,
                a.onboardingId,
                a.subjectId,
                registrationId,
                p.certificateId,
                custodyKeyId,
                envelope.nonce,
                envelope.ciphertext,
                envelope.authTag,
                envelope.evidenceSha256
              ]),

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
                  $1,$2,$3,$4,1,$5,
                  $6,$7,NULL,$8,$9
                FROM hbce_ipr_v4_registrations
                WHERE registration_id = $10
                  AND certificate_id = $1
                  AND onboarding_id = $2
                  AND subject_id = $3
                  AND session_id = $4
                  AND evidence_sha256 = $6
                RETURNING certificate_id,
                  payload_sha256
              `, [
                p.certificateId,
                a.onboardingId,
                a.subjectId,
                a.sessionId,
                issuerKeyId,
                p.evidenceSha256,
                certificate.payloadSha256,
                certificate.signature,
                p.issuedAt,
                registrationId
              ])
            ],
            {
              isolationLevel: "ReadCommitted",
              readOnly: false
            }
          );

          const stored = results[3]?.[0];

          if (
            results[2]?.length !== 1 ||
            results[3]?.length !== 1 ||
            stored?.certificate_id !==
              p.certificateId ||
            stored?.payload_sha256 !==
              certificate.payloadSha256
          ) {
            return null;
          }

          return {
            committed: true,
            certificate
          };
        }
      }
    );
  } finally {
    custodyKey.fill(0);
  }
}
