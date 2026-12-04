import "server-only";

import {
  createHash,
  createPublicKey,
  verify
} from "node:crypto";

import {
  stableStringify
} from "../ipr-certificate-chain";

export type Gate05DecisionPayload = {
  protocol: "HBCE-IPR-HUMAN-DECISION-v1";
  decisionId: string;
  requestId: string;
  onboardingId: string;
  subjectId: string;
  operatorKeyId: string;
  previousPayloadSha256: string;
  policySha256: string;
  identityEvidenceSha256: string;
  decision: "APPROVE" | "REJECT";
  identityVerified: boolean;
  decidedAt: string;
};

export type SignedGate05Decision = {
  payload: Gate05DecisionPayload;
  payloadSha256: string;
  signature: string;
};

export function verifyGate05Decision(
  decision: SignedGate05Decision,
  expected: {
    requestId: string;
    onboardingId: string;
    subjectId: string;
    previousPayloadSha256: string;
    policySha256: string;
    requestedAt: string;
  }
): boolean {
  try {
    const pem =
      process.env.HBCE_GATE05_OPERATOR_PUBLIC_KEY;

    const operatorKeyId =
      process.env.HBCE_GATE05_OPERATOR_KEY_ID;

    if (!pem || !operatorKeyId) return false;

    const key = createPublicKey(
      pem.replace(/\\n/g, "\n")
    );

    if (key.asymmetricKeyType !== "ed25519") {
      return false;
    }

    const p = decision.payload;

    if (
      p.protocol !== "HBCE-IPR-HUMAN-DECISION-v1" ||
      p.operatorKeyId !== operatorKeyId ||
      p.requestId !== expected.requestId ||
      p.onboardingId !== expected.onboardingId ||
      p.subjectId !== expected.subjectId ||
      p.previousPayloadSha256 !==
        expected.previousPayloadSha256 ||
      p.policySha256 !== expected.policySha256 ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(
        p.decisionId
      ) ||
      !["APPROVE", "REJECT"].includes(p.decision) ||
      p.identityVerified !==
        (p.decision === "APPROVE")
    ) {
      return false;
    }

    for (const digest of [
      p.previousPayloadSha256,
      p.policySha256,
      p.identityEvidenceSha256,
      decision.payloadSha256
    ]) {
      if (
        typeof digest !== "string" ||
        !/^[0-9a-f]{64}$/.test(digest)
      ) return false;
    }

    const date = new Date(p.decidedAt);
    const requested = Date.parse(expected.requestedAt);

    if (
      !Number.isFinite(date.getTime()) ||
      !Number.isFinite(requested) ||
      date.toISOString() !== p.decidedAt ||
      date.getTime() < requested ||
      date.getTime() > Date.now()
    ) {
      return false;
    }

    const bytes = Buffer.from(
      "HBCE-IPR-HUMAN-DECISION-v1\n" +
      stableStringify(p),
      "utf8"
    );

    const digest = createHash("sha256")
      .update(bytes)
      .digest("hex");

    if (digest !== decision.payloadSha256) {
      return false;
    }

    if (
      typeof decision.signature !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(
        decision.signature
      )
    ) return false;

    const signature = Buffer.from(
      decision.signature,
      "base64url"
    );

    if (
      signature.length !== 64 ||
      signature.toString("base64url") !==
        decision.signature
    ) return false;

    return verify(
      null,
      bytes,
      key,
      signature
    );

  } catch {
    return false;
  }
}
