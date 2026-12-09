export type IprStartDestination =
  | "/onboarding/phase-1"
  | "/onboarding/v4";

export function getIprStartDestination(
  profile: unknown
): IprStartDestination {
  return profile === "v4"
    ? "/onboarding/v4"
    : "/onboarding/phase-1";
}

export type IprV4ContactInput = {
  email: string;
  phone: string;
};

/**
 * Client input validation only.
 *
 * Neither this function nor its result constitutes
 * contact verification or identity evidence.
 */
export function normalizeIprV4ContactInput(
  email: string,
  phone: string
): IprV4ContactInput | null {
  const normalizedEmail =
    email.trim().toLowerCase();

  const normalizedPhone =
    phone.trim().replace(/[\s-]/g, "");

  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/
      .test(normalizedEmail)
  ) {
    return null;
  }

  if (
    !/^\+[1-9][0-9]{6,14}$/
      .test(normalizedPhone)
  ) {
    return null;
  }

  return {
    email: normalizedEmail,
    phone: normalizedPhone
  };
}

/**
 * Strict UI response validation only.
 * A positive response is not identity evidence.
 */
export function isIprV4IntakeAvailable(
  status: number,
  payload: unknown
): boolean {
  if (
    status !== 200 ||
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return false;
  }

  const data = payload as Record<string, unknown>;

  return (
    Object.keys(data).length === 6 &&
    data.ok === true &&
    data.profile ===
      "HBCE-IPR-EU-MIN-V4-CANDIDATE" &&
    data.intake_available === true &&
    data.certificate_issued === false &&
    data.runtime_access_authorized === false &&
    data.decision === "HOLD"
  );
}
