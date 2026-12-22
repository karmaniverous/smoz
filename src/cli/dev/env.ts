import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const inferDefaultStage = (verbose: boolean): string => {
  // Prefer “dev”; explicit --stage overrides remain available.
  if (verbose)
    console.log('[dev] inferring stage: dev (explicit --stage overrides)');
  return 'dev';
};

/**
 * Resolve the effective stage for dev according to precedence:
 * 1) CLI --stage
 * 2) `plugins.smoz.stage` in the get-dotenv config
 * 3) process.env.STAGE
 * 4) inferDefaultStage() fallback ("dev")
 */
export const resolveStage = (
  cliStage: string | undefined,
  configStage: string | undefined,
  verbose: boolean,
): string => {
  if (typeof cliStage === 'string' && cliStage.trim().length > 0) {
    if (verbose) console.log(`[dev] stage (cli): ${cliStage}`);
    return cliStage;
  }

  const fromConfig = configStage?.trim();
  if (fromConfig) {
    if (verbose) console.log(`[dev] stage (config): ${fromConfig}`);
    return fromConfig;
  }

  const envStage =
    typeof process.env.STAGE === 'string' ? process.env.STAGE : undefined;
  if (envStage && envStage.trim().length > 0) {
    if (verbose) console.log(`[dev] stage (env): ${envStage}`);
    return envStage.trim();
  }

  return inferDefaultStage(verbose);
};

/** What seeding reads of the app: its declared env keys and stage params. */
type SeedableApp = {
  global: { envKeys: readonly string[] };
  stage: { envKeys: readonly string[] };
  stages: Partial<Record<string, { params: Record<string, unknown> }>>;
};

/**
 * Load the app's config with the project's own tsx, as the inline backend and
 * the openapi task do. Plain Node can't load every config: it has no tsconfig
 * paths, extensionless imports or enums.
 */
const loadApp = async (root: string): Promise<SeedableApp> => {
  const projectFile = path.resolve(root, 'package.json');
  // The ES module next to the CommonJS one that `resolve` finds, which fails on
  // the older supported Node versions, such as 22.19.0.
  const tsx = path.resolve(
    createRequire(projectFile).resolve('tsx/esm/api'),
    '../index.mjs',
  );
  const { tsImport } = (await import(pathToFileURL(tsx).href)) as {
    tsImport: (
      specifier: string,
      parentURL: string,
    ) => Promise<{ app: SeedableApp }>;
  };
  const { app } = await tsImport(
    './app/config/app.config.ts',
    pathToFileURL(projectFile).href,
  );
  return app;
};

/**
 * Seed `process.env` with the values the app's config has for its `envKeys`
 * in the given stage, as the provider environment does when deployed. A
 * variable that is already set stays. Without a loadable config it warns and
 * seeds only `STAGE`.
 */
export const seedEnvForStage = async (
  root: string,
  stage: string,
  verbose: boolean,
): Promise<void> => {
  const seed = (key: string, value: unknown) => {
    if (key in process.env) return;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      process.env[key] = String(value);
      if (verbose) console.log(`[dev] env: ${key}=${String(value)}`);
    } else if (verbose) {
      console.log(
        `[dev] env: skip ${key} (no string, number or boolean value)`,
      );
    }
  };

  try {
    const app = await loadApp(root);
    // Like `${param:KEY}`: the stage's value, else the global one.
    const params = {
      ...app.stages.default?.params,
      ...app.stages[stage]?.params,
    };
    for (const key of [...app.global.envKeys, ...app.stage.envKeys]) {
      seed(key, params[key]);
    }
  } catch (e) {
    console.warn(
      '[dev] env: could not read app/config/app.config.ts, so its values are not set:',
      (e as Error).message,
    );
  }
  // A last resort, also when it is set but empty.
  if (!process.env.STAGE) {
    process.env.STAGE = stage;
    if (verbose) console.log(`[dev] env: STAGE=${stage}`);
  }
};
