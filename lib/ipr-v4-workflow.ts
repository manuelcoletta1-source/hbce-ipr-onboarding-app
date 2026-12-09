import { IPR_V4_PROFILE } from "./ipr-v4-profile";

export function getIprV4Workflow(
  contactConfirmed: boolean
) {
  return {
    profile: IPR_V4_PROFILE,
    decision: "HOLD",
    profile_activated: false,
    runtime_access_authorized: false,

    gates: [
      {
        gate: 1,
        framework: "UNEBDO",
        status: contactConfirmed
          ? "CONTACT_CONFIRMED"
          : "NOT_ESTABLISHED",
        reason: contactConfirmed
          ? "CERTIFICATE_PENDING"
          : "CONTACT_NOT_ESTABLISHED",
        certificate_issued: false,
        collection_authorized: false
      },
      {
        gate: 2,
        framework: "OPC",
        status: "HOLD",
        reason: "FISCAL_SOURCE_NOT_CONFIGURED",
        certificate_issued: false,
        collection_authorized: false
      },
      {
        gate: 3,
        framework: "NEUROLOOP",
        status: "HOLD",
        reason: "CIVIL_SOURCE_NOT_CONFIGURED",
        certificate_issued: false,
        collection_authorized: false
      },
      {
        gate: 4,
        framework: "METAEXCHANGE",
        status: "SUSPENDED",
        reason: "PHOTO_POLICY_PENDING",
        certificate_issued: false,
        collection_authorized: false
      },
      {
        gate: 5,
        framework: "CYBERGLOBAL",
        status: "HOLD",
        reason: "PREREQUISITES_PENDING",
        certificate_issued: false,
        collection_authorized: false
      },
      {
        gate: 6,
        framework: "IOSPACE",
        status: "DENIED",
        reason: "ACCESS_NOT_AUTHORIZED",
        certificate_issued: false,
        collection_authorized: false
      }
    ]
  } as const;
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function exactFields(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>
): boolean {
  return (
    Object.keys(actual).length ===
      Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, value]) =>
        Object.hasOwn(actual, key) &&
        actual[key] === value
    )
  );
}

/**
 * Display contract only.
 * Never grants server-side authorization.
 */
export function matchesIprV4Workflow(
  value: unknown,
  contactConfirmed: boolean
): boolean {
  if (!isRecord(value)) return false;

  const expected =
    getIprV4Workflow(contactConfirmed);

  const {
    gates: actualGates,
    ...actualHeader
  } = value;

  const {
    gates: expectedGates,
    ...expectedHeader
  } = expected;

  if (
    !exactFields(actualHeader, expectedHeader) ||
    !Array.isArray(actualGates) ||
    actualGates.length !== expectedGates.length
  ) {
    return false;
  }

  return expectedGates.every((gate, index) => {
    const actual: unknown = actualGates[index];

    return (
      isRecord(actual) &&
      exactFields(actual, gate)
    );
  });
}
