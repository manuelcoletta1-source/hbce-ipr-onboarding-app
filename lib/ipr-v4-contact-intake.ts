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
