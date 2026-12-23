/**
 * The environment one function gets under `smoz dev`, for both local backends:
 * what a deploy assigns to it, plus the names in `plugins.smoz.localEnvKeys`.
 * Pure: the caller passes the local environment in.
 *
 * @module
 */
import { z } from 'zod';

/**
 * The variable through which `smoz dev` tells its backend the
 * `plugins.smoz.localEnvKeys` (a JSON array). Unset outside `smoz dev`.
 */
export const LOCAL_ENV_KEYS_VAR = 'SMOZ_LOCAL_ENV_KEYS';

/**
 * Read the names `smoz dev` passed on.
 *
 * @param source - the backend's environment
 * @returns the names, or `undefined` outside `smoz dev`
 */
export const readLocalEnvKeys = (
  source: NodeJS.ProcessEnv,
): string[] | undefined => {
  const raw = source[LOCAL_ENV_KEYS_VAR];
  return raw ? z.array(z.string()).parse(JSON.parse(raw)) : undefined;
};

/** Inputs of {@link buildFunctionEnv}. */
export interface FunctionEnvInput {
  /** The function's `environment` over the provider's, as in serverless.ts. */
  assigned: Record<string, unknown>;
  /** A value as deployed, or `undefined` when it can't be known locally. */
  resolve: (value: unknown) => string | undefined;
  /** Names to pass on from `source` although a deploy doesn't assign them. */
  localEnvKeys: readonly string[];
  /** The local environment (shell and dotenv files). */
  source: NodeJS.ProcessEnv;
}

/**
 * Build one function's environment.
 *
 * A value that can't be known locally, such as the URL of a deployed queue,
 * comes from `source` when set there. An assigned value otherwise beats
 * `source`, and also a local-only name. As in Serverless, `null` unassigns.
 *
 * @returns the environment, and the assigned names left without a value
 */
export const buildFunctionEnv = ({
  assigned,
  resolve,
  localEnvKeys,
  source,
}: FunctionEnvInput): { env: Record<string, string>; missing: string[] } => {
  const env: Record<string, string> = {};
  const missing: string[] = [];
  for (const [key, value] of Object.entries(assigned)) {
    if (value === null || value === undefined) continue;
    const resolved = resolve(value) ?? (source[key] || undefined);
    if (resolved === undefined) missing.push(key);
    else env[key] = resolved;
  }
  for (const key of localEnvKeys) {
    const value = source[key];
    if (value && !(key in env)) env[key] = value;
  }
  return { env, missing };
};

/**
 * Describe the assigned variables that have no value locally.
 *
 * @param missingByFunction - {@link buildFunctionEnv}'s `missing`, by function
 * @returns a message, or `undefined` when nothing is missing
 */
export const describeMissing = (
  missingByFunction: Readonly<Record<string, readonly string[]>>,
): string | undefined => {
  const functionsByKey = new Map<string, string[]>();
  for (const [name, keys] of Object.entries(missingByFunction)) {
    for (const key of keys) {
      functionsByKey.set(key, [...(functionsByKey.get(key) ?? []), name]);
    }
  }
  if (functionsByKey.size === 0) return undefined;
  const total = Object.keys(missingByFunction).length;
  const lines = [...functionsByKey].map(
    ([key, names]) =>
      `  ${key} (${names.length === total ? 'every function' : names.join(', ')})`,
  );
  return [
    "Not set, because the value isn't known locally. To use one in dev, set it in a dotenv file:",
    ...lines,
  ].join('\n');
};
