export const IPR_IDENTITY_INTAKE_CONTRACT =
  Object.freeze({
    contractId: "HBCE-IPR-INTAKE-001",
    version: "0.1",
    status: "CANDIDATE",
    authority: "DECLARATION_ONLY",
    biometricCaptureRequired: false,
    sourceVerificationRequired: true,
    legalCertification: false
  } as const);

const fields = [
  "first_name",
  "last_name",
  "date_of_birth",
  "nationality",
  "residence_country",
  "document_type",
  "document_issuer_country"
] as const;

const documentTypes = [
  "CIE",
  "EU_NATIONAL_ID",
  "PASSPORT"
] as const;

function validName(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 120 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value) &&
    /\p{L}/u.test(value)
  );
}

function validCountry(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length === 2 &&
    !/[^A-Z]/.test(value)
  );
}

function validDate(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length !== 10 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000")
  ) {
    return false;
  }

  const parsed = new Date(
    value + "T00:00:00.000Z"
  );

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function result(valid: boolean, reason: string) {
  return {
    valid,
    reason,
    identityAssurance: "UNVERIFIED",
    identityVerified: false,
    sourceProofVerified: false,
    persistenceConfirmed: false,
    identityGatePassed: false,
    authorityGatePassed: false,
    executionGatePassed: false,
    iprIssuanceAuthorized: false,
    runtimeAuthorization: false,
    legalCertification: false
  } as const;
}

export function evaluateIdentityIntake(
  input: unknown,
  serverDate: unknown
) {
  if (!validDate(serverDate)) {
    return result(false, "INVALID_REFERENCE_DATE");
  }

  try {
    if (
      typeof input !== "object" ||
      input === null ||
      Array.isArray(input)
    ) {
      return result(false, "INVALID_INPUT");
    }

    const prototype = Object.getPrototypeOf(input);

    if (
      prototype !== Object.prototype &&
      prototype !== null
    ) {
      return result(false, "INVALID_INPUT");
    }

    const keys = Reflect.ownKeys(input);

    if (
      keys.length !== fields.length ||
      !fields.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(
            input,
            key
          )
      )
    ) {
      return result(false, "INVALID_FIELDS");
    }

    const record: Record<string, unknown> =
      Object.create(null);

    for (const field of fields) {
      const descriptor =
        Object.getOwnPropertyDescriptor(input, field);

      if (
        !descriptor ||
        !descriptor.enumerable ||
        !Object.prototype.hasOwnProperty.call(
          descriptor,
          "value"
        )
      ) {
        return result(false, "INVALID_FIELDS");
      }

      record[field] = descriptor.value;
    }

    if (
      !validName(record.first_name) ||
      !validName(record.last_name)
    ) {
      return result(false, "INVALID_NAME");
    }

    if (
      !validDate(record.date_of_birth) ||
      record.date_of_birth > serverDate
    ) {
      return result(false, "INVALID_BIRTH_DATE");
    }

    if (
      !validCountry(record.nationality) ||
      !validCountry(record.residence_country) ||
      !validCountry(record.document_issuer_country)
    ) {
      return result(false, "INVALID_COUNTRY_FORMAT");
    }

    if (
      !documentTypes.some(
        (type) => type === record.document_type
      )
    ) {
      return result(false, "INVALID_DOCUMENT_TYPE");
    }

    if (
      record.document_type === "CIE" &&
      record.document_issuer_country !== "IT"
    ) {
      return result(false, "INVALID_CIE_ISSUER");
    }

    return result(
      true,
      "DECLARATION_FORMAT_ACCEPTED"
    );
  } catch {
    return result(false, "INVALID_INPUT");
  }
}
