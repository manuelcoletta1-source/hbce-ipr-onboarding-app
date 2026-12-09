import { describe, expect, it, vi } from "vitest";

import {
  readIprV4ContactEvidence
} from "../lib/server/ipr-v4-contact-evidence";

const authority = {
  sessionId: "session_synthetic",
  onboardingId: "onb_synthetic",
  subjectId: "sub_synthetic",
  issuedState: "CONTACT_VERIFIED" as const
};

const row = {
  email_event_hash: "a".repeat(64),
  phone_event_hash: "b".repeat(64),
  contact_event_hash: "c".repeat(64),
  rotation_event_hash: "d".repeat(64),
  genesis_event_hash: "e".repeat(64)
};

describe("IPR V4 persistent contact evidence", () => {
  it("returns minimized persisted event references", async () => {
    const query = vi.fn().mockResolvedValue([row]);

    await expect(
      readIprV4ContactEvidence(authority, query)
    ).resolves.toEqual({
      emailEventHash: row.email_event_hash,
      phoneEventHash: row.phone_event_hash,
      contactEventHash: row.contact_event_hash,
      rotationEventHash: row.rotation_event_hash,
      genesisEventHash: row.genesis_event_hash
    });

    expect(query).toHaveBeenCalledWith(
      expect.any(String),
      [
        authority.sessionId,
        authority.onboardingId,
        authority.subjectId
      ]
    );
  });

  it("uses the canonical session and event tables", async () => {
    const query = vi.fn().mockResolvedValue([row]);

    await readIprV4ContactEvidence(authority, query);

    const statement = query.mock.calls[0]?.[0];

    expect(typeof statement).toBe("string");

    expect(statement)
      .toContain("HBCE_SESSION_EVENT_HASH_V1");

    expect(statement)
      .toContain("prev.event_seq = x.event_seq - 1");

    expect(statement)
      .toContain("x.event_payload_sha256");

    expect(statement)
      .toContain("r.previous_event_hash = c.event_hash");


    expect(statement)
      .toContain("hbce_onboarding_sessions");

    expect(statement)
      .toContain("hbce_onboarding_session_events");

    expect(statement)
      .toContain("p.subject_id = s.subject_id");

    expect(statement)
      .toContain("p.onboarding_id = s.onboarding_id");

    expect(statement)
      .toContain("o.revocation_state = 'clear'");

    expect(statement)
      .toContain("SESSION_REVOKED");

    expect(statement)
      .not.toMatch(/\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
  });

  it("rejects incomplete authority without querying", async () => {
    const query = vi.fn();

    await expect(
      readIprV4ContactEvidence(
        { ...authority, issuedState: "STARTED" },
        query
      )
    ).resolves.toBeNull();

    expect(query).not.toHaveBeenCalled();
  });

  it("rejects an empty subject binding", async () => {
    const query = vi.fn();

    await expect(
      readIprV4ContactEvidence(
        { ...authority, subjectId: "" },
        query
      )
    ).resolves.toBeNull();

    expect(query).not.toHaveBeenCalled();
  });

  const invalidCases = [
    [],
    [row, row],
    [{ ...row, email_event_hash: null }],
    [{ ...row, phone_event_hash: "invalid" }],
    [{
      ...row,
      contact_event_hash: row.email_event_hash
    }],
    [{ ...row, genesis_event_hash: undefined }]
  ];

  invalidCases.forEach((rows, index) => {
    it(`rejects invalid evidence case ${index}`, async () => {
      const query = vi.fn().mockResolvedValue(rows);

      await expect(
        readIprV4ContactEvidence(authority, query)
      ).resolves.toBeNull();
    });
  });

  it("does not substitute simulated evidence on failure", async () => {
    const query = vi.fn()
      .mockRejectedValue(new Error("synthetic outage"));

    await expect(
      readIprV4ContactEvidence(authority, query)
    ).rejects.toThrow("synthetic outage");
  });
});
