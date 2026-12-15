import "server-only";
import {
  START_NOTICE_VERSION,
  START_NOTICE_SHA256
} from "../onboarding-start-notice";

import { evaluateUatEnvironment, isApprovedUatDatabase, isContactPilotApproved } from "@/lib/client-uat-boundary";

import {
  timingSafeEqual, createHmac
} from "node:crypto";

import { neon } from "@neondatabase/serverless";

import {
  deriveRecoveryContactDigest
} from "./ipr-recovery-contact-binding";

import type {
  OnboardingSessionAuthority
} from "./onboarding-session-authority";

export async function assertRecoveryContactAuthority(
  authority: OnboardingSessionAuthority,
  channel: "EMAIL" | "PHONE",
  contact: string
): Promise<void> {

  if (process.env.HBCE_PRODUCTION_MODE) throw new Error("PRODUCTION_CONTACT_SCOPE_DENIED");
  const contactUat = process.env.HBCE_CLIENT_UAT === "contacts-only";
  if (process.env.HBCE_CLIENT_UAT === "registration-only") {
    throw new Error("CONTACT_UAT_SCOPE_DENIED");
  }
  if (contactUat) {
    if (!isContactPilotApproved()) {
      throw new Error("CONTACT_PRIVACY_APPROVAL_REQUIRED");
    }
    if (evaluateUatEnvironment(process.env).kind !== "preview" || (channel !== "EMAIL" && channel !== "PHONE")) throw new Error("CONTACT_UAT_CONFIGURATION_DENIED");
    const key = Buffer.from(process.env.HBCE_UAT_ALLOWLIST_KEY!, "hex");
    const expected = Buffer.from((channel === "EMAIL" ? process.env.HBCE_UAT_EMAIL_HMAC : process.env.HBCE_UAT_PHONE_HMAC)!, "hex");
    const actual = createHmac("sha256", key).update(`HBCE-UAT-CONTACT-V1:${channel}:${contact}`, "utf8").digest();
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error("CONTACT_UAT_RECIPIENT_DENIED");
  }
  if (!contactUat && (process.env.HBCE_GATE01_PREVIEW !== "1" || process.env.VERCEL_ENV === "production")) return;
  const url = contactUat ? process.env.DATABASE_URL : process.env.HBCE_GATE01_LAB_DATABASE_URL;
  if (!url || url !== process.env.DATABASE_URL || (contactUat ? !isApprovedUatDatabase(url) : new URL(url).hostname !== "ep-polished-grass-bhnt3rm2.c-10.eu-central-1.aws.neon.tech")) {
    throw new Error(
      "RECOVERY_DATABASE_BINDING_INVALID"
    );
  }

  if (authority.issuedState !== "STARTED") {
    throw new Error(
      "RECOVERY_SESSION_STATE_INVALID"
    );
  }

  const sql = neon(url);

  // New contact qualification must bind to the exact
  // current acknowledgement, never a historical receipt.
  if (contactUat) {
    const receipts = await sql`
      SELECT 1 AS accepted
      FROM hbce_onboarding_start_requests r
      JOIN hbce_onboarding_sessions s
        ON s.session_id = r.session_id
        AND s.subject_id = r.subject_id
        AND s.onboarding_id = r.onboarding_id
      JOIN hbce_onboardings o
        ON o.onboarding_id = r.onboarding_id
        AND o.subject_id = r.subject_id
      WHERE r.session_id = ${authority.sessionId}
        AND r.subject_id = ${authority.subjectId}
        AND r.onboarding_id = ${authority.onboardingId}
        AND r.notice_version = ${START_NOTICE_VERSION}
        AND r.notice_sha256 = ${START_NOTICE_SHA256}
        AND r.notice_accepted_at = r.created_at
        AND r.created_at = s.issued_at
        AND s.issued_state = 'STARTED'
        AND s.absolute_expires_at > statement_timestamp()
        AND o.revocation_state = 'clear'
        AND NOT EXISTS (
          SELECT 1 FROM hbce_onboarding_session_events e
          WHERE e.session_id = s.session_id
          AND e.event_type IN (
            'SESSION_REVOKED',
            'SESSION_ROTATED',
            'SESSION_EXPIRED'
          )
        )
      LIMIT 2
    `;

    if (
      receipts.length !== 1 ||
      receipts[0]?.accepted !== 1
    ) {
      throw new Error("CONTACT_NOTICE_REQUIRED");
    }
  }


  const rows = await sql`
    SELECT
      a.subject_id,
      a.onboarding_id,
      a.lookup_key_id,
      a.expected_email_digest,
      a.expected_phone_digest,
      (
        a.expires_at > statement_timestamp()
        AND s.absolute_expires_at >
            statement_timestamp()
        AND o.revocation_state = 'clear'
        AND s.issued_state = 'STARTED'
        AND s.rotated_from_session_id =
            a.source_session_id
        AND NOT EXISTS (
          SELECT 1
          FROM hbce_onboarding_session_events e
          WHERE e.session_id = s.session_id
            AND e.event_type IN (
              'SESSION_ROTATED',
              'SESSION_REVOKED',
              'SESSION_EXPIRED'
            )
        )
      ) AS authority_valid
    FROM hbce_ipr_recovery_consumptions c
    JOIN hbce_ipr_recovery_authorizations a
      ON a.authorization_id =
         c.authorization_id
    JOIN hbce_onboarding_sessions s
      ON s.session_id =
         c.recovery_session_id
     AND s.subject_id = a.subject_id
     AND s.onboarding_id = a.onboarding_id
    JOIN hbce_onboardings o
      ON o.onboarding_id = a.onboarding_id
     AND o.subject_id = a.subject_id
    WHERE c.recovery_session_id =
      ${authority.sessionId}
    LIMIT 2
  `;

  if (rows.length === 0) {
    return;
  }

  const row = rows[0];

  if (
    rows.length !== 1 ||
    !row ||
    row.authority_valid !== true ||
    row.subject_id !== authority.subjectId ||
    row.onboarding_id !== authority.onboardingId
  ) {
    throw new Error(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  }

  if (
    channel !== "EMAIL" &&
    channel !== "PHONE"
  ) {
    throw new Error("RECOVERY_CHANNEL_DENIED");
  }

  const expected =
    channel === "EMAIL"
      ? row.expected_email_digest
      : row.expected_phone_digest;

  if (
    typeof expected !== "string" ||
    !/^[0-9a-f]{64}$/.test(expected)
  ) {
    throw new Error(
      "RECOVERY_CONTACT_DIGEST_INVALID"
    );
  }

  const actual = deriveRecoveryContactDigest(
    contact,
    channel,
    {
      subjectId: authority.subjectId,
      onboardingId: authority.onboardingId,
      lookupKeyId: row.lookup_key_id
    }
  );

  if (
    !timingSafeEqual(
      Buffer.from(actual, "hex"),
      Buffer.from(expected, "hex")
    )
  ) {
    throw new Error(
      "RECOVERY_CONTACT_AUTHORITY_DENIED"
    );
  }
}
