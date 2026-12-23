/**
 * The stage of a `smoz dev` run. Reads and may set `process.env.STAGE`.
 *
 * @module
 */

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

/**
 * Set `STAGE` to the stage when it is unset or empty, for an app config that
 * reads it. Functions get theirs from the config, as in a deploy.
 */
export const seedStage = (stage: string, verbose: boolean): void => {
  if (process.env.STAGE) return;
  process.env.STAGE = stage;
  if (verbose) console.log(`[dev] env: STAGE=${stage}`);
};
