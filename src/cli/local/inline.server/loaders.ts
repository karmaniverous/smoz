import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  binaryMediaTypesOf,
  DEFAULT_BINARY_MEDIA_TYPES,
} from './binaryMediaTypes';
import type { ServerlessConfig, StageParams } from './variables';

export type AppLike = {
  buildAllServerlessFunctions: () => Record<string, unknown>;
  /** Provider-level environment: the app's global and stage `envKeys`. */
  environment: Record<string, string>;
  stages: StageParams;
};

/**
 * Load downstream registers to populate the app registry.
 * Tries TS/JS candidates and logs which one was loaded when SMOZ_VERBOSE is set.
 */
export const loadRegisters = async (root: string): Promise<void> => {
  const candidates = [
    path.resolve(root, 'app', 'generated', 'register.functions.ts'),
    path.resolve(root, 'app', 'generated', 'register.functions.mts'),
    path.resolve(root, 'app', 'generated', 'register.functions.js'),
    path.resolve(root, 'app', 'generated', 'register.functions.mjs'),
  ];
  for (const p of candidates) {
    try {
      const url = pathToFileURL(p).href;
      await import(url);
      if (process.env.SMOZ_VERBOSE) {
        const rel = path.relative(root, p).split(path.sep).join('/');
        console.log('[inline] registers loaded:', rel);
      }
      return;
    } catch {
      // try next candidate
    }
  }
  console.warn(
    '[inline] Could not load app/generated/register.functions.*. Run "npx --no smoz register" before inline dev.',
  );
};

/**
 * Load the App instance (TS source) from the downstream project.
 * Returns only the surface needed by the inline server.
 */
export const loadApp = async (root: string): Promise<AppLike> => {
  const p = path.resolve(root, 'app', 'config', 'app.config.ts');
  const url = pathToFileURL(p).href;
  const mod = (await import(url)) as Record<string, unknown>;
  const app = mod.app as AppLike | undefined;
  if (!app || typeof app.buildAllServerlessFunctions !== 'function') {
    throw new Error(
      'Failed to load app/config/app.config.ts (missing export "app").',
    );
  }
  return app;
};

/** The project's `serverless.ts`, or why it isn't there. */
export type LoadedServerlessConfig =
  { config: ServerlessConfig } | { config?: undefined; problem: string };

/**
 * Load the project's `serverless.ts`. When it is missing or fails to load
 * (with a warning naming the error), the inline server works without it.
 */
export const loadServerlessConfig = async (
  root: string,
): Promise<LoadedServerlessConfig> => {
  const p = path.resolve(root, 'serverless.ts');
  if (!existsSync(p)) return { problem: 'no serverless.ts' };
  try {
    const mod = (await import(pathToFileURL(p).href)) as { default?: unknown };
    // Serverless accepts a Promise as the default export.
    return { config: ((await mod.default) ?? {}) as ServerlessConfig };
  } catch (e) {
    console.warn(
      `[inline] Could not load serverless.ts (${String(e)}); using default binaryMediaTypes, and only envKeys and fnEnvKeys for each function's environment.`,
    );
    return { problem: 'serverless.ts failed to load' };
  }
};

/** Binary media types the inline server applies, and where they came from. */
export type BinaryMediaTypes = {
  types: readonly string[];
  /** Human-readable origin, printed at startup. */
  source: string;
};

/**
 * `provider.apiGateway.binaryMediaTypes` of the project's `serverless.ts`, so
 * request bodies are encoded in dev as the deployed API encodes them. Without
 * a loaded config, {@link DEFAULT_BINARY_MEDIA_TYPES}.
 */
export const binaryMediaTypesFrom = (
  loaded: LoadedServerlessConfig,
): BinaryMediaTypes =>
  loaded.config
    ? {
        types: binaryMediaTypesOf(loaded.config),
        source: 'serverless.ts provider.apiGateway.binaryMediaTypes',
      }
    : {
        types: DEFAULT_BINARY_MEDIA_TYPES,
        source: `defaults (${loaded.problem})`,
      };
