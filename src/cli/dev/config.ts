/**
 * The smoz plugin's config: the `plugins.smoz` slice of
 * `getdotenv.config.*`. A host that mounts the plugin validates and merges
 * it with `smozPluginConfigSchema`. The standalone `smoz` bin has smoz's
 * commands at its root, not a mounted plugin, so there
 * `readProjectSmozConfig` reads it from the project's
 * `getdotenv.config.json` (JSON only). Reads that file, writes nothing.
 *
 * @module
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

/** `plugins.smoz` in a get-dotenv config. */
export const smozPluginConfigSchema = z.object({
  /** Default stage of `smoz dev` (`--stage` beats it). */
  stage: z.string().optional(),
  /** When `smoz dev` establishes the host's AWS session (default `auto`). */
  aws: z.enum(['auto', 'always', 'never']).optional(),
  /**
   * Names of local variables `smoz dev` passes on to every function although a
   * deploy doesn't assign them, such as the URL of a local database.
   */
  localEnvKeys: z.array(z.string()).optional(),
});

/** The parsed `plugins.smoz` config. */
export type SmozPluginConfig = z.output<typeof smozPluginConfigSchema>;

/**
 * Read `plugins.smoz` from `<root>/getdotenv.config.json`.
 *
 * @param root - the project root
 * @returns the config; empty without the file or the slice
 * @throws Error when the slice is invalid
 */
export const readProjectSmozConfig = (root: string): SmozPluginConfig => {
  const file = path.resolve(root, 'getdotenv.config.json');
  if (!existsSync(file)) return {};
  const { plugins } = JSON.parse(readFileSync(file, 'utf8')) as {
    plugins?: { smoz?: unknown };
  };
  const parsed = smozPluginConfigSchema.safeParse(plugins?.smoz ?? {});
  if (parsed.success) return parsed.data;
  throw new Error(
    `Invalid plugins.smoz in ${file}:\n${z.prettifyError(parsed.error)}`,
  );
};
