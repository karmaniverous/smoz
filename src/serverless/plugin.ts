/**
 * Serverless Framework plugin (`@karmaniverous/smoz/serverless-plugin`).
 *
 * - Before package and deploy, runs `smoz register` with the packaged CLI in a
 *   child process, so that the registers are fresh. Fails when it fails.
 * - Before serverless-offline starts under `smoz dev`, gives each function its
 *   own environment (see offlineEnv.ts).
 *
 * @module
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { applyOfflineEnv, type OfflineService } from './offlineEnv';

const runRegister = (): void => {
  // From the built plugin: dist/mjs/serverless-plugin.js -> dist/cli/index.mjs
  const cliPath = path.resolve(import.meta.dirname, '../cli/index.mjs');
  const res = spawnSync(process.execPath, [cliPath, 'register'], {
    stdio: 'inherit',
    shell: false,
  });
  const code: string =
    typeof res.status === 'number' ? String(res.status) : 'unknown';
  if (res.status !== 0)
    throw new Error(`smoz register failed (exit code ${code})`);
};

/** The plugin class Serverless constructs. */
export default class SmozPlugin {
  /** Lifecycle hooks, by Serverless event name. */
  hooks: Record<string, () => void>;

  /** @param serverless - the Serverless instance, with the loaded service */
  constructor(serverless: { service: OfflineService }) {
    this.hooks = {
      // Package lifecycle
      'before:package:initialize': runRegister,
      // Deploy lifecycles where functions/artifacts can be (re)built
      'before:deploy:function:initialize': runRegister,
      'before:deploy:deploy': runRegister,
      // Variables are resolved, and serverless-offline hasn't read them yet.
      'before:offline:start:init': () => {
        applyOfflineEnv(serverless.service);
      },
    };
  }
}
