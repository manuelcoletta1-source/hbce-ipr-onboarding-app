export type IprCanonicalStatusView = {
  readonly revision: number;

  readonly contactState:
    | "STARTED"
    | "CONTACT_VERIFIED";

  readonly reconciliationRequired: boolean;

  readonly decision: "HOLD";
};

function record(
  value: unknown
): Record<string, unknown> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const keys = Object.keys(value);

  return (
    keys.length === expected.length &&
    expected.every(key =>
      Object.prototype.hasOwnProperty.call(
        value,
        key
      )
    )
  );
}

/**
 * Display-only validation.
 * Never establishes server authority.
 */
export function parseIprCanonicalStatusView(
  input: unknown
): IprCanonicalStatusView | null {

  const envelope = record(input);

  if (
    !envelope ||
    !exactKeys(envelope, [
      "ok",
      "status",
      "data",
      "error"
    ]) ||
    envelope.ok !== true ||
    envelope.status !== "success" ||
    envelope.error !== null
  ) {
    return null;
  }

  const data = record(envelope.data);

  if (
    !data ||
    !exactKeys(data, [
      "source",
      "revision",
      "contact_session_state",
      "existing_identity_reconciliation_required",
      "identity_verification_established",
      "credential_issuance_authorized",
      "runtime_access_authorized",
      "decision"
    ])
  ) {
    return null;
  }

  if (
    data.source !== "CANONICAL_SERVER_STATE" ||
    typeof data.revision !== "number" ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    (
      data.contact_session_state !== "STARTED" &&
      data.contact_session_state !== "CONTACT_VERIFIED"
    ) ||
    typeof data.existing_identity_reconciliation_required
      !== "boolean" ||
    data.identity_verification_established !== false ||
    data.credential_issuance_authorized !== false ||
    data.runtime_access_authorized !== false ||
    data.decision !== "HOLD"
  ) {
    return null;
  }

  return {
    revision: data.revision,

    contactState:
      data.contact_session_state,

    reconciliationRequired:
      data.existing_identity_reconciliation_required,

    decision: "HOLD"
  };
}
