import "server-only";

import type {
  PrivateIdentityCustodyKeyProvider
} from "@/lib/server/neon-ipr-identity-private-repository";

export const PRIVATE_CUSTODY_KEY_PROFILE =
  "HBCE-IPR-CUSTODY-KEY-1.0" as const;

export type CustodyKeyState =
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED"
  | "RETIRED";

export type CustodyKeyDescriptor = Readonly<{
  profile: typeof PRIVATE_CUSTODY_KEY_PROFILE;
  algorithm: "AES-256-GCM";
  purpose: "IPR_PRIVATE_IDENTITY_CUSTODY";
  environment: "LOCAL_TEST";
  keyId: string;
  subjectId: string;
  onboardingId: string;
  state: CustodyKeyState;
  validFrom: string;
  validUntil: string;
}>;

export interface CustodyKeyRegistry {
  getDescriptor(
    keyId: string
  ): Promise<CustodyKeyDescriptor | null>;
}

export interface CustodyKeyMaterialSource {
  // Must return an independently owned buffer.
  loadKey(
    keyId: string
  ): Promise<Buffer | null>;
}

type Binding = Parameters<
  PrivateIdentityCustodyKeyProvider["resolveForCustody"]
>[0];

function validId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 160 &&
    !/[^A-Za-z0-9._:-]/.test(value)
  );
}

function timestamp(value: unknown): number {
  if (typeof value !== "string") {
    return NaN;
  }

  const parsed = Date.parse(value);

  if (
    !Number.isFinite(parsed) ||
    new Date(parsed).toISOString() !== value
  ) {
    return NaN;
  }

  return parsed;
}

function eligible(
  descriptor: CustodyKeyDescriptor,
  binding: Binding,
  now: number
): boolean {
  const start = timestamp(descriptor.validFrom);
  const end = timestamp(descriptor.validUntil);

  return (
    descriptor.profile === PRIVATE_CUSTODY_KEY_PROFILE &&
    descriptor.algorithm === "AES-256-GCM" &&
    descriptor.purpose === "IPR_PRIVATE_IDENTITY_CUSTODY" &&
    descriptor.environment === "LOCAL_TEST" &&
    descriptor.state === "ACTIVE" &&
    descriptor.keyId === binding.keyId &&
    descriptor.subjectId === binding.subjectId &&
    descriptor.onboardingId === binding.onboardingId &&
    Number.isFinite(now) &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start < end &&
    start <= now &&
    now < end
  );
}

export class LocalPrivateCustodyKeyProvider
implements PrivateIdentityCustodyKeyProvider {
  constructor(
    private readonly registry: CustodyKeyRegistry,
    private readonly materialSource: CustodyKeyMaterialSource,
    private readonly clock: () => Date = () => new Date()
  ) {}

  async resolveForCustody(
    supplied: Binding
  ): Promise<Buffer | null> {
    let material: Buffer | null = null;

    try {
      const binding = Object.freeze({
        subjectId: supplied.subjectId,
        onboardingId: supplied.onboardingId,
        sessionId: supplied.sessionId,
        requestId: supplied.requestId,
        recordId: supplied.recordId,
        keyId: supplied.keyId
      });

      if (!Object.values(binding).every(validId)) {
        return null;
      }

      const descriptor =
        await this.registry.getDescriptor(binding.keyId);

      if (!descriptor) {
        return null;
      }

      const initial = Object.freeze({ ...descriptor });

      if (!eligible(
        initial,
        binding,
        this.clock().getTime()
      )) {
        return null;
      }

      material = await this.materialSource.loadKey(
        binding.keyId
      );

      if (
        !Buffer.isBuffer(material) ||
        material.length !== 32
      ) {
        return null;
      }

      // Recheck authority after asynchronous key retrieval.
      const current =
        await this.registry.getDescriptor(binding.keyId);

      if (
        !current ||
        !eligible(
          current,
          binding,
          this.clock().getTime()
        ) ||
        current.validFrom !== initial.validFrom ||
        current.validUntil !== initial.validUntil
      ) {
        return null;
      }

      return Buffer.from(material);

    } catch {
      return null;
    } finally {
      if (Buffer.isBuffer(material)) {
        material.fill(0);
      }
    }
  }
}
