import "server-only";

import {
  sealDocumentDeclaration
} from "./ipr-document-declaration-custody";

import {
  parseDocumentDeclaration
} from "../ipr-document-declaration";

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
  signGateCertificate
} from "./ipr-6gate-certificate-crypto";

import {
  sealDocument
} from "./ipr-document-envelope";

import {
  createPrivateBlobArtifactStore
} from "./private-blob-artifact-store";

import {
  createNeonPrivateArtifactMetadataRepository
} from "./neon-private-artifact-repository";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

import {
  ATOMIC_LOCK_ONBOARDING_SQL,
  ATOMIC_LOCK_SESSION_SQL
} from "./ipr-private-custody-atomic-sql";

const LIVE_AUTHORITY = `
  EXISTS (
    SELECT 1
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
      AND s.absolute_expires_at > statement_timestamp()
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
            OR e.occurred_at > statement_timestamp()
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
  )
`;

export async function acquireDocumentGate(
  authority: OnboardingSessionAuthority,
  gate: 2 | 3,
  previousInput: unknown,
  front: File,
  back: File,
  declaration: Record<string, string>
) {
  const issuer = getGateIssuer();

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("PRIVATE_STORAGE_NOT_CONFIGURED");
  }

  const previous = await requirePreviousGateCertificate(
    authority,
    gate,
    previousInput
  );

  const sql = issuer.sql;
  const acquisitionId = `acq_${randomUUID()}`;

  const sealedDeclaration = sealDocumentDeclaration(
    parseDocumentDeclaration(gate, declaration),
    {
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      acquisitionId,
      gate
    }
  );

  const kind =
    gate === 2
      ? "FISCAL_DOCUMENT"
      : "IDENTITY_DOCUMENT";

  const prefix =
    gate === 2
      ? "hbce-private/fiscal-document/"
      : "hbce-private/identity-document/";

  const frontDigest = createHash("sha256")
    .update(new Uint8Array(await front.arrayBuffer()))
    .digest("hex");

  const backDigest = createHash("sha256")
    .update(new Uint8Array(await back.arrayBuffer()))
    .digest("hex");

  if (frontDigest === backDigest) {
    throw new Error("DOCUMENT_SIDES_IDENTICAL");
  }

  const records: Array<{
    side: "FRONT" | "BACK";
    artifactId: string;
    blobReference: string;
  } & Awaited<ReturnType<typeof sealDocument>>> = [];

  for (const [side, file] of [
    ["FRONT", front],
    ["BACK", back]
  ] as const) {
    const artifactId = `artifact_${randomUUID()}`;

    const blobReference = prefix + randomUUID();

    const envelope = await sealDocument(file, {
      onboardingId: authority.onboardingId,
      subjectId: authority.subjectId,
      acquisitionId,
      artifactId,
      gate,
      side
    });

    records.push({
      side,
      artifactId,
      blobReference,
      ...envelope
    });
  }

  const ids = [
    authority.sessionId,
    authority.onboardingId,
    authority.subjectId
  ];

  const options = {
    isolationLevel: "ReadCommitted" as const,
    readOnly: false
  };

  let reserved = false;
  let stage = "RESERVATION";

  try {
    const reservation = await sql.transaction(
      txn => [
        txn.query(
          ATOMIC_LOCK_ONBOARDING_SQL,
          [authority.onboardingId, authority.subjectId]
        ),

        txn.query(
          ATOMIC_LOCK_SESSION_SQL,
          ids
        ),

        txn.query(`
          INSERT INTO hbce_document_acquisitions (
            acquisition_id,
            onboarding_id,
            subject_id,
            gate_number,
            declaration_ciphertext,
            declaration_sha256
          )
          SELECT $4,$2,$3,$5,$8,$9
          WHERE ${LIVE_AUTHORITY}
          AND EXISTS (
            SELECT 1
            FROM hbce_ipr_v4_certificates
            WHERE certificate_id = $6
              AND onboarding_id = $2
              AND subject_id = $3
              AND gate_number = $5 - 1
              AND payload_sha256 = $7
          )
          RETURNING acquisition_id
        `, [
          ...ids,
          acquisitionId,
          gate,
          previous.payload.certificateId,
          previous.payloadSha256,
          sealedDeclaration.envelope,
          sealedDeclaration.sha256
        ]),

        ...records.map(r => txn.query(`
          INSERT INTO hbce_document_upload_intents (
            acquisition_id,
            onboarding_id,
            subject_id,
            side,
            artifact_id,
            blob_reference,
            sha256,
            mime_type,
            size_bytes
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          RETURNING artifact_id
        `, [
          acquisitionId,
          authority.onboardingId,
          authority.subjectId,
          r.side,
          r.artifactId,
          r.blobReference,
          r.sha256,
          r.mimeType,
          r.sizeBytes
        ]))
      ],
      options
    );

    if (
      reservation[2]?.length !== 1 ||
      reservation[3]?.length !== 1 ||
      reservation[4]?.length !== 1
    ) {
      throw new Error("RESERVATION_UNCONFIRMED");
    }

    reserved = true;
    stage = "PRIVATE_CUSTODY";

    const blobStore =
      createPrivateBlobArtifactStore();

    const metadata =
      createNeonPrivateArtifactMetadataRepository();

    for (const record of records) {
      const uploaded = await blobStore.upload({
        reservation: {
          artifactId: record.artifactId,
          blobReference: record.blobReference
        },
        onboardingId: authority.onboardingId,
        subjectId: authority.subjectId,
        artifactKind: kind,
        mimeType: record.mimeType,
        body: record.body
      });

      if (
        uploaded.artifactId !== record.artifactId ||
        uploaded.blobReference !== record.blobReference ||
        uploaded.sha256 !== record.sha256 ||
        uploaded.sizeBytes !== record.sizeBytes
      ) {
        throw new Error("ARTIFACT_INTEGRITY_MISMATCH");
      }

      await metadata.insert(uploaded);
    }

    stage = "CERTIFICATE_SIGNING";

    const evidenceSha256 = createHash("sha256")
      .update(JSON.stringify({
        profile: "HBCE-DOCUMENT-EVIDENCE-v2",
        declarationSha256: sealedDeclaration.sha256,
        acquisitionId,
        gate,
        previousPayloadSha256:
          previous.payloadSha256,
        artifacts: records.map(r => ({
          side: r.side,
          artifactId: r.artifactId,
          sha256: r.sha256
        }))
      }))
      .digest("hex");

    const certificate = signGateCertificate({
      protocol: CERTIFICATE_PROFILE,
      certificateId: `cert_${randomUUID()}`,
      issuerKeyId: issuer.keyId,
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      gate,
      issuedAt: new Date().toISOString(),
      evidenceSha256,
      previousPayloadSha256:
        previous.payloadSha256
    }, issuer.privateKey);

    const p = certificate.payload;

    stage = "ATOMIC_COMPLETION";

    const completion = await sql.transaction(
      txn => [
        txn.query(
          ATOMIC_LOCK_ONBOARDING_SQL,
          [authority.onboardingId, authority.subjectId]
        ),

        txn.query(
          ATOMIC_LOCK_SESSION_SQL,
          ids
        ),

        txn.query(`
          UPDATE hbce_document_acquisitions
          SET status = 'COMPLETE',
              completed_at = statement_timestamp()
          WHERE acquisition_id = $4
            AND onboarding_id = $2
            AND subject_id = $3
            AND status = 'STAGING'
            AND ${LIVE_AUTHORITY}
          RETURNING acquisition_id
        `, [...ids, acquisitionId]),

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
          SELECT $4,$2,$3,$1,$5::smallint,$6,
                 $7,$8,$9,$10,$11
          FROM hbce_document_acquisitions
          WHERE acquisition_id = $12
            AND onboarding_id = $2
            AND subject_id = $3
            AND gate_number = $5::smallint
            AND status = 'COMPLETE'
            AND ${LIVE_AUTHORITY}
          RETURNING certificate_id, payload_sha256
        `, [
          ...ids,
          p.certificateId,
          gate,
          p.issuerKeyId,
          p.evidenceSha256,
          certificate.payloadSha256,
          p.previousPayloadSha256,
          certificate.signature,
          p.issuedAt,
          acquisitionId
        ])
      ],
      options
    );

    if (
      completion[2]?.length !== 1 ||
      completion[3]?.length !== 1 ||
      completion[3]?.[0]?.certificate_id !==
        p.certificateId ||
      completion[3]?.[0]?.payload_sha256 !==
        certificate.payloadSha256
    ) {
      throw new Error("ISSUANCE_UNCONFIRMED");
    }

    return certificate;

  } catch (error) {
    const candidate =
      error && typeof error === "object"
        ? (error as { code?: unknown }).code
        : undefined;

    const sqlState =
      typeof candidate === "string" &&
      /^[A-Z0-9]{5}$/.test(candidate)
        ? candidate
        : null;

    console.warn(
      "[HBCE_DOCUMENT_GATE_FAILURE]",
      JSON.stringify({
        gate,
        stage,
        sqlState
      })
    );

    if (reserved) {
      try {
        await sql.query(`
          UPDATE hbce_document_acquisitions
          SET status = 'RECONCILIATION_REQUIRED'
          WHERE acquisition_id = $1
            AND onboarding_id = $2
            AND subject_id = $3
            AND status = 'STAGING'
        `, [
          acquisitionId,
          authority.onboardingId,
          authority.subjectId
        ]);
      } catch {
        // Preserve evidence for reconciliation.
      }
    }

    throw error;
  }
}
