import { describe, expect, it } from "vitest";

import {
  getIprV4Workflow,
  matchesIprV4Workflow
} from "../lib/ipr-v4-workflow";

describe("IPR V4 unified workflow", () => {
  it("defines exactly six ordered gates", () => {
    expect(
      getIprV4Workflow(false).gates.map(
        gate => gate.gate
      )
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("uses the six MATRIX-SIX frameworks", () => {
    expect(
      getIprV4Workflow(false).gates.map(
        gate => gate.framework
      )
    ).toEqual([
      "UNEBDO",
      "OPC",
      "NEUROLOOP",
      "METAEXCHANGE",
      "CYBERGLOBAL",
      "IOSPACE"
    ]);
  });

  it("does not confirm contact by default", () => {
    expect(
      getIprV4Workflow(false).gates[0].status
    ).toBe("NOT_ESTABLISHED");
  });

  it("distinguishes contact confirmation from issuance", () => {
    const state = getIprV4Workflow(true);

    expect(state.gates[0].status)
      .toBe("CONTACT_CONFIRMED");

    expect(state.gates[0].certificate_issued)
      .toBe(false);
  });

  it("does not advance other gates after OTP", () => {
    expect(
      getIprV4Workflow(true).gates.slice(1)
    ).toEqual(
      getIprV4Workflow(false).gates.slice(1)
    );
  });

  it("keeps all candidate collection disabled", () => {
    for (
      const gate of getIprV4Workflow(true).gates
    ) {
      expect(gate.collection_authorized)
        .toBe(false);

      expect(gate.certificate_issued)
        .toBe(false);
    }
  });

  it("suspends photographic evidence", () => {
    expect(
      getIprV4Workflow(true).gates[3].status
    ).toBe("SUSPENDED");
  });

  it("keeps access denied", () => {
    const state = getIprV4Workflow(true);

    expect(state.gates[5].status)
      .toBe("DENIED");

    expect(state.runtime_access_authorized)
      .toBe(false);

    expect(state.profile_activated)
      .toBe(false);
  });

  it("validates the exact display contract", () => {
    expect(
      matchesIprV4Workflow(
        getIprV4Workflow(true),
        true
      )
    ).toBe(true);
  });

  it("rejects a conflicting contact state", () => {
    expect(
      matchesIprV4Workflow(
        getIprV4Workflow(false),
        true
      )
    ).toBe(false);
  });

  it("rejects unauthorized activation", () => {
    expect(
      matchesIprV4Workflow(
        {
          ...getIprV4Workflow(true),
          profile_activated: true
        },
        true
      )
    ).toBe(false);
  });

  it("rejects invented certificate issuance", () => {
    const state = getIprV4Workflow(true);

    expect(
      matchesIprV4Workflow(
        {
          ...state,
          gates: state.gates.map(gate => ({
            ...gate,
            certificate_issued: true
          }))
        },
        true
      )
    ).toBe(false);
  });

  it("rejects malformed or incomplete workflows", () => {
    const invalid = [
      null,
      [],
      {},
      {
        ...getIprV4Workflow(true),
        gates: []
      }
    ];

    for (const value of invalid) {
      expect(
        matchesIprV4Workflow(value, true)
      ).toBe(false);
    }
  });

  it("rejects unexpected private fields", () => {
    expect(
      matchesIprV4Workflow(
        {
          ...getIprV4Workflow(true),
          subject_id: "synthetic_subject"
        },
        true
      )
    ).toBe(false);
  });
});
