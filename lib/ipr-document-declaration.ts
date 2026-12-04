export const COMMON_FIELDS = [
  ["firstName", "Nome", "text"],
  ["lastName", "Cognome", "text"],
  ["fiscalCode", "Codice fiscale", "text"],
  ["birthDate", "Data di nascita", "date"],
  ["birthPlace", "Luogo di nascita", "text"],
  ["sex", "Sesso riportato sul documento", "text"],
  ["expiryDate", "Data di scadenza", "date"]
] as const;

export const CIE_FIELDS = [
  ["documentNumber", "Numero CIE", "text"],
  ["citizenship", "Cittadinanza", "text"],
  ["issueDate", "Data di emissione", "date"]
] as const;

export function declarationFields(gate: 2 | 3) {
  return gate === 2
    ? [...COMMON_FIELDS]
    : [...COMMON_FIELDS, ...CIE_FIELDS];
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(value + "T00:00:00Z");

  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

export function parseDocumentDeclaration(
  gate: 2 | 3,
  input: unknown
): Record<string, string> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("DECLARATION_INVALID");
  }

  const source = input as Record<string, unknown>;
  const fields = declarationFields(gate);
  const output: Record<string, string> = {};

  if (Object.keys(source).length !== fields.length) {
    throw new Error("DECLARATION_FIELDS_INVALID");
  }

  for (const [key, , type] of fields) {
    const raw = source[key];

    if (typeof raw !== "string") {
      throw new Error("DECLARATION_FIELD_REQUIRED");
    }

    const value = raw.normalize("NFC").trim();

    if (
      !value ||
      value.length > 150 ||
      /[\u0000-\u001f\u007f]/.test(value)
    ) {
      throw new Error("DECLARATION_FIELD_INVALID");
    }

    if (type === "date" && !validDate(value)) {
      throw new Error("DECLARATION_DATE_INVALID");
    }

    output[key] = value;
  }

  function requiredField(key: string): string {
    const value = output[key];

    if (typeof value !== "string" || !value) {
      throw new Error("DECLARATION_FIELD_REQUIRED");
    }

    return value;
  }

  const fiscalCode =
    requiredField("fiscalCode").toUpperCase();

  if (
    !/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/
      .test(fiscalCode)
  ) {
    throw new Error("FISCAL_CODE_FORMAT_INVALID");
  }

  output.fiscalCode = fiscalCode;

  const sex = requiredField("sex").toUpperCase();

  if (!["M", "F", "X"].includes(sex)) {
    throw new Error("DOCUMENT_SEX_INVALID");
  }

  output.sex = sex;

  const birthDate = requiredField("birthDate");
  const expiryDate = requiredField("expiryDate");

  if (gate === 3) {
    const documentNumber =
      requiredField("documentNumber").toUpperCase();

    const issueDate = requiredField("issueDate");

    if (!/^[A-Z0-9]{5,20}$/.test(documentNumber)) {
      throw new Error("CIE_NUMBER_INVALID");
    }

    output.documentNumber = documentNumber;

    if (
      issueDate < birthDate ||
      expiryDate < issueDate
    ) {
      throw new Error("DOCUMENT_DATE_ORDER_INVALID");
    }
  }

  if (expiryDate < birthDate) {
    throw new Error("DOCUMENT_DATE_ORDER_INVALID");
  }

  return output;
}
