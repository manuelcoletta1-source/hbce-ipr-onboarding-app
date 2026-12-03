import "server-only";

import type {
  OnboardingSessionDatabaseExecutor
} from "@/lib/server/neon-onboarding-session-repository";

import {
  NeonIprPrivateCustodyKeyRegistry
} from "@/lib/server/neon-ipr-private-custody-key-registry";

import {
  LocalPrivateCustodyKeyProvider,
  type CustodyKeyMaterialSource
} from "@/lib/server/ipr-private-custody-key-provider";

import {
  NeonIprIdentityPrivateRepository
} from "@/lib/server/neon-ipr-identity-private-repository";

/**
 * Explicit LOCAL_TEST composition.
 *
 * No default database connection.
 * No default key material source.
 * No environment-based fallback.
 * No HTTP or production activation.
 */
export function createLocalPrivateCustody(
  dependencies: Readonly<{
    executor: OnboardingSessionDatabaseExecutor;
    materialSource: CustodyKeyMaterialSource;
    clock?: () => Date;
  }>
): NeonIprIdentityPrivateRepository {
  const executor = dependencies.executor;
  const materialSource = dependencies.materialSource;
  const clock = dependencies.clock ?? (() => new Date());

  if (
    !executor ||
    typeof executor.query !== "function" ||
    typeof executor.transaction !== "function" ||
    !materialSource ||
    typeof materialSource.loadKey !== "function" ||
    typeof clock !== "function"
  ) {
    throw new Error("PRIVATE_CUSTODY_DEPENDENCY_REQUIRED");
  }

  const registry =
    new NeonIprPrivateCustodyKeyRegistry(executor);

  const provider =
    new LocalPrivateCustodyKeyProvider(
      registry,
      materialSource,
      clock
    );

  return new NeonIprIdentityPrivateRepository(
    executor,
    provider,
    clock
  );
}
