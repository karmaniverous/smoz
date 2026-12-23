/**
 * Gives each function under `smoz dev --local offline` the environment a deploy
 * assigns to it. Changes the loaded Serverless service in memory, just before
 * serverless-offline reads it. Does nothing outside `smoz dev`.
 *
 * @module
 */
import {
  buildFunctionEnv,
  describeMissing,
  readLocalEnvKeys,
} from './functionEnv';

/** The parts of a loaded Serverless service this module reads and changes. */
export interface OfflineService {
  provider: { environment?: Record<string, unknown> };
  functions?: Record<string, { environment?: Record<string, unknown> }>;
  custom?: Record<string, unknown>;
}

/** Printed once the environments are set, so that `smoz dev` knows they are. */
export const OFFLINE_ENV_READY = '[smoz] function environments set';

/** serverless-offline options that let the whole local environment in. */
const LEAKY_OPTIONS = ['localEnvironment', 'useInProcess'] as const;

/** Serverless has resolved its variables; what is still an object is CloudFormation's. */
const resolveScalar = (value: unknown): string | undefined =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? String(value)
    : undefined;

/**
 * Set every function's environment on `service`.
 *
 * serverless-offline's `localEnvironment` would add the whole local
 * environment, and `useInProcess` runs every function in one process, so both
 * are turned off.
 *
 * @param service - the loaded service, changed in place
 * @param source - the local environment
 */
export const applyOfflineEnv = (
  service: OfflineService,
  source: NodeJS.ProcessEnv = process.env,
): void => {
  const localEnvKeys = readLocalEnvKeys(source);
  if (!localEnvKeys) return;

  const shared = service.provider.environment;
  const missing: Record<string, string[]> = {};
  for (const [name, fn] of Object.entries(service.functions ?? {})) {
    const built = buildFunctionEnv({
      assigned: { ...shared, ...fn.environment },
      resolve: resolveScalar,
      localEnvKeys,
      source,
    });
    fn.environment = built.env;
    missing[name] = built.missing;
  }
  // Each function now has its share; what is left here would come back.
  service.provider.environment = {};

  const offline = service.custom?.['serverless-offline'] as
    Partial<Record<(typeof LEAKY_OPTIONS)[number], boolean>> | undefined;
  for (const option of LEAKY_OPTIONS) {
    if (!offline?.[option]) continue;
    offline[option] = false;
    console.warn(
      `[smoz] Ignoring serverless-offline's ${option}: a function gets only its own variables. List local-only names in plugins.smoz.localEnvKeys.`,
    );
  }
  const notice = describeMissing(missing);
  if (notice) console.warn(`[smoz] ${notice}`);
  // To stderr, like serverless-offline's own messages.
  console.warn(OFFLINE_ENV_READY);
};
