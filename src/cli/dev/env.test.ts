/* REQUIREMENTS ADDRESSED (TEST)
- #57: `smoz dev` seeds process.env from the app config the template ships, so
  that its handlers validate: the stage's value, else the global one. What is
  already set stays, and a config that can't be loaded is reported.
*/
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { seedEnvForStage } from './env';

/**
 * The template's own app config. Its imports are spelled out, since the copy
 * has no node_modules: smoz is this repo's source.
 */
const templateConfig = readFileSync(
  'templates/default/app/config/app.config.ts',
  'utf8',
)
  .replace(
    "'@karmaniverous/smoz'",
    JSON.stringify(pathToFileURL('src/index.ts').href),
  )
  .replace("'zod'", JSON.stringify(import.meta.resolve('zod')));
const keys = [
  'PROFILE',
  'REGION',
  'SERVICE_NAME',
  'STAGE',
  'DEBUG',
  'PORT',
  'LIST',
];

describe('seedEnvForStage', () => {
  let root: string;
  const warn = vi.spyOn(console, 'warn');

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'smoz-env-'));
    for (const key of keys) vi.stubEnv(key, undefined);
    warn.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const seeded = () =>
    Object.fromEntries(
      keys.filter((k) => k in process.env).map((k) => [k, process.env[k]]),
    );
  const writeConfig = (code: string) => {
    mkdirSync(path.join(root, 'app', 'config'), { recursive: true });
    writeFileSync(path.join(root, 'app', 'config', 'app.config.ts'), code);
  };

  it("seeds the values of the template's own config", async () => {
    writeConfig(templateConfig);
    await seedEnvForStage(root, 'dev', false);
    expect(seeded()).toEqual({
      PROFILE: 'dev',
      REGION: 'us-east-1',
      SERVICE_NAME: 'my-smoz-app',
      STAGE: 'dev',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps what is set, and seeds global values for an unknown stage', async () => {
    process.env.REGION = 'eu-west-1';
    process.env.PROFILE = '';
    writeConfig(templateConfig);
    await seedEnvForStage(root, 'nope', false);
    expect(seeded()).toEqual({
      PROFILE: '',
      REGION: 'eu-west-1',
      SERVICE_NAME: 'my-smoz-app',
      STAGE: 'nope',
    });
  });

  it("prefers the stage's value, and skips what isn't a scalar", async () => {
    writeConfig(`export const app = {
      global: { envKeys: ['REGION', 'DEBUG', 'PORT', 'LIST'] },
      stage: { envKeys: ['STAGE'] },
      stages: {
        default: { params: { REGION: 'us-east-1', DEBUG: false, PORT: 80, LIST: [1] } },
        prod: { params: { REGION: 'eu-west-1', STAGE: 'production' } },
      },
    };`);
    await seedEnvForStage(root, 'prod', false);
    expect(seeded()).toEqual({
      REGION: 'eu-west-1',
      DEBUG: 'false',
      PORT: '80',
      STAGE: 'production',
    });
  });

  it("warns when the config can't be loaded, and seeds STAGE", async () => {
    process.env.STAGE = '';
    writeConfig(`throw new Error('bad config');`);
    await seedEnvForStage(root, 'dev', false);
    expect(seeded()).toEqual({ STAGE: 'dev' });
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'bad config');
  });
});
