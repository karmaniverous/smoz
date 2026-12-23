/**
 * Builds the environment of every function the inline dev server runs, from
 * `serverless.ts` and the app config. Pure.
 *
 * @module
 */
import {
  buildFunctionEnv,
  describeMissing,
} from '@/src/serverless/functionEnv';

import { baseEnv } from './baseEnv';
import type { AppLike } from './loaders';
import {
  resolveMap,
  resolveVariables,
  type ServerlessConfig,
  type VariableContext,
} from './variables';

type FunctionDefs = Record<string, { environment?: unknown } | undefined>;

/** `functions` of a config, which Serverless also accepts as a list of maps. */
const functionDefs = (functions: unknown): FunctionDefs =>
  (Array.isArray(functions)
    ? Object.assign({}, ...(functions as object[]))
    : (functions ?? {})) as FunctionDefs;

/**
 * Build each function's environment.
 *
 * @param app - the app, whose functions are built
 * @param config - the loaded `serverless.ts`; without it, the app's
 * own `envKeys` and `fnEnvKeys` are all a function gets
 * @param stage - the stage whose params apply
 * @param localEnvKeys - `plugins.smoz.localEnvKeys`
 * @param source - the local environment
 * @returns the environments by function name, and a notice naming the
 * variables that have no value locally, if any
 */
export const buildFunctionEnvs = ({
  app,
  config,
  stage,
  localEnvKeys,
  source,
}: {
  app: AppLike;
  config: ServerlessConfig | undefined;
  stage: string;
  localEnvKeys: readonly string[];
  source: NodeJS.ProcessEnv;
}): { envs: Record<string, Record<string, string>>; notice?: string } => {
  const ctx: VariableContext = {
    stage,
    stages: config?.stages ?? app.stages,
    config: config ?? {},
    source,
  };
  const resolve = (value: unknown) => resolveVariables(value, ctx);
  const base = baseEnv(source, resolve(config?.provider?.region));
  const shared = config ? config.provider?.environment : app.environment;
  const configured = functionDefs(config?.functions);

  const envs: Record<string, Record<string, string>> = {};
  const missing: Record<string, string[]> = {};
  const built = functionDefs(app.buildAllServerlessFunctions());
  for (const [name, def] of Object.entries(built)) {
    const own = (configured[name] ?? def)?.environment;
    const maps = [shared, own].map((value) => ({
      value,
      map: resolveMap(value, ctx),
    }));
    const result = buildFunctionEnv({
      assigned: { ...maps[0]?.map, ...maps[1]?.map },
      resolve,
      localEnvKeys,
      source,
    });
    envs[name] = { ...base, ...result.env };
    missing[name] = [
      ...result.missing,
      // A whole map that isn't known, such as `${file(env.yml)}`.
      ...maps.flatMap(({ value, map }) =>
        map
          ? []
          : [
              `the variables in ${String(value)}; list these in plugins.smoz.localEnvKeys too`,
            ],
      ),
    ];
  }
  const notice = describeMissing(missing);
  return { envs, ...(notice ? { notice } : {}) };
};
