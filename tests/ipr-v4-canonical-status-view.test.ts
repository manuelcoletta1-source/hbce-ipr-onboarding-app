import {
  describe,
  expect,
  it
} from "vitest";

import { createElement } from "react";

import {
  renderToStaticMarkup
} from "react-dom/server";

import {
  parseIprCanonicalStatusView
} from "../lib/ipr-v4-canonical-status-view";

import IprV4CanonicalStatus
  from "../components/IprV4CanonicalStatus";

function fixture() {
  return {
    ok: true,
    status: "success",
    data: {
      source: "CANONICAL_SERVER_STATE",
      revision: 3,
      contact_session_state:
        "CONTACT_VERIFIED",
      existing_identity_reconciliation_required:
        false,
      identity_verification_established:
        false,
      credential_issuance_authorized:
        false,
      runtime_access_authorized:
        false,
      decision: "HOLD"
    },
    error: null
  };
}

describe("Canonical IPR customer status", () => {

  it("accepts the exact minimized server response", () => {
    expect(
      parseIprCanonicalStatusView(
        fixture()
      )
    ).toEqual({
      revision: 3,
      contactState: "CONTACT_VERIFIED",
      reconciliationRequired: false,
      decision: "HOLD"
    });
  });

  it("accepts an incomplete started session", () => {
    const input = fixture();

    input.data.contact_session_state =
      "STARTED";

    expect(
      parseIprCanonicalStatusView(input)
        ?.contactState
    ).toBe("STARTED");
  });

  it("preserves the reconciliation requirement", () => {
    const input = fixture();

    input.data
      .existing_identity_reconciliation_required =
      true;

    expect(
      parseIprCanonicalStatusView(input)
        ?.reconciliationRequired
    ).toBe(true);
  });

  it("rejects unavailable responses", () => {
    expect(
      parseIprCanonicalStatusView(null)
    ).toBeNull();

    expect(
      parseIprCanonicalStatusView({
        ok: false,
        status: "error",
        data: null
      })
    ).toBeNull();
  });

  const invalid = [
    {source: "DEMO"},
    {revision: -1},
    {revision: 1.5},
    {revision: "3"},
    {revision: Number.MAX_SAFE_INTEGER + 1},
    {contact_session_state: "APPROVED"},
    {existing_identity_reconciliation_required: null},
    {identity_verification_established: true},
    {credential_issuance_authorized: true},
    {runtime_access_authorized: true},
    {decision: "ALLOW"},
    {subject_id: "synthetic_identifier"},
    {tenant_id: "synthetic_tenant"}
  ];

  for (const change of invalid) {
    it(`rejects invalid projection ${JSON.stringify(change)}`, () => {

      const input = fixture();

      expect(
        parseIprCanonicalStatusView({
          ...input,
          data: {
            ...input.data,
            ...change
          }
        })
      ).toBeNull();
    });
  }

  it("rejects missing required fields", () => {
    const input = fixture();

    const {
      decision: _ignored,
      ...data
    } = input.data;

    expect(
      parseIprCanonicalStatusView({
        ...input,
        data
      })
    ).toBeNull();
  });

  it("rejects an extended outer envelope", () => {
    expect(
      parseIprCanonicalStatusView({
        ...fixture(),
        extra: "unexpected"
      })
    ).toBeNull();
  });

  it("renders no positive claim before consultation", () => {

    const html = renderToStaticMarkup(
      createElement(
        IprV4CanonicalStatus
      )
    );

    expect(html).toContain(
      "Stato non ancora consultato."
    );

    expect(html).toContain(
      "AUTORITÀ OPERATIVA: HOLD"
    );

    expect(html).not.toContain(
      "Recapiti confermati"
    );

    expect(html).not.toContain(
      "<form"
    );
  });
});
