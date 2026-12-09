import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";

import {
  buildIprV4ContactSource
} from "../lib/server/ipr-v4-contact-source";

const authority = {
  sessionId: "session_synthetic",
  onboardingId: "onb_synthetic",
  subjectId: "sub_synthetic",
  issuedState: "CONTACT_VERIFIED" as const
};

const evidence = {
  emailEventHash: "a".repeat(64),
  phoneEventHash: "b".repeat(64),
  contactEventHash: "c".repeat(64),
  rotationEventHash: "d".repeat(64),
  genesisEventHash: "e".repeat(64)
};

describe("IPR V4 private source artifact", () => {
  it("matches the independent fixed-byte vector", () => {
    const source = buildIprV4ContactSource(
      authority,
      evidence
    );

    expect(source?.source_digest).toEqual({
      algorithm: "SHA-256",
      value:
        "0043aa746e827a1efb79ace1492d322acb5e6be243a681bd55e52a8f0dbe980b"
    });
  });

  it("hashes exact serialized bytes", () => {
    const source = buildIprV4ContactSource(
      authority,
      evidence
    );

    if (!source) {
      throw new Error("Missing source");
    }

    expect(source.source_digest.value)
      .toBe(
        createHash("sha256")
          .update(source.bytes)
          .digest("hex")
      );
  });

  it("produces deterministic source bytes", () => {
    expect(
      buildIprV4ContactSource(authority, evidence)
    ).toEqual(
      buildIprV4ContactSource(authority, evidence)
    );
  });

  it("binds the source to the subject", () => {
    const a = buildIprV4ContactSource(
      authority,
      evidence
    );

    const b = buildIprV4ContactSource(
      {
        ...authority,
        subjectId: "sub_other"
      },
      evidence
    );

    expect(a?.source_digest.value)
      .not.toBe(b?.source_digest.value);
  });

  it("detects changed source evidence", () => {
    const a = buildIprV4ContactSource(
      authority,
      evidence
    );

    const b = buildIprV4ContactSource(
      authority,
      {
        ...evidence,
        emailEventHash: "f".repeat(64)
      }
    );

    expect(a?.source_digest.value)
      .not.toBe(b?.source_digest.value);
  });

  it("rejects STARTED authority", () => {
    expect(
      buildIprV4ContactSource(
        {
          ...authority,
          issuedState: "STARTED"
        },
        evidence
      )
    ).toBeNull();
  });

  it("rejects invalid evidence", () => {
    expect(
      buildIprV4ContactSource(
        authority,
        {
          ...evidence,
          emailEventHash: "invalid"
        }
      )
    ).toBeNull();
  });

  it("rejects repeated event digests", () => {
    expect(
      buildIprV4ContactSource(
        authority,
        {
          ...evidence,
          phoneEventHash: evidence.emailEventHash
        }
      )
    ).toBeNull();
  });

  it("rejects invalid subject identifiers", () => {
    expect(
      buildIprV4ContactSource(
        {
          ...authority,
          subjectId: "invalid\nidentifier"
        },
        evidence
      )
    ).toBeNull();
  });

  it("does not claim certificate issuance", () => {
    const source = buildIprV4ContactSource(
      authority,
      evidence
    );

    if (!source) {
      throw new Error("Missing source");
    }

    const json = JSON.parse(
      source.bytes.toString("utf8")
    );

    expect(json.gate).toBe(1);
    expect(json.signatures).toBeUndefined();
    expect(json.time_proof).toBeUndefined();
    expect(json.record_digest).toBeUndefined();
    expect(json.authorization_ref).toBeUndefined();
  });
});
