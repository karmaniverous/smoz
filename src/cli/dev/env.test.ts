/* REQUIREMENTS ADDRESSED (TEST)
- #57: `smoz dev` seeds process.env from the app config the template ships, so
  that its handlers validate: the stage's value, else the global one. What is
  already set stays, and a config that can't be loaded is reported.
*/
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { seedEnvForStage } from './env';

/** The template's own app config, with this repo's source as smoz. */
const templateConfig = readFileSync(
  'templates/default/app/config/app.config.ts',
  'utf8',
).replace(
  "'@karmaniverous/smoz'",
  JSON.stringify(pathToFileURL('src/index.ts').href),
);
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
    // An app with this repo's packages.
    symlinkSync(
      path.resolve('node_modules'),
      path.join(root, 'node_modules'),
      'junction',
    );
    writeFileSync(path.join(root, 'package.json'), '{ "type": "module" }');
    for (const key of keys) vi.stubEnv(key, undefined);
    warn.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    // Retried: on Windows a child that has just ended can still lock it.
    rmSync(root, { recursive: true, force: true, maxRetries: 10 });
  });

  const seeded = () =>
    Object.fromEntries(
      keys.filter((k) => k in process.env).map((k) => [k, process.env[k]]),
    );
  const writeConfig = (code: string, file = 'app.config.ts') => {
    mkdirSync(path.join(root, 'app', 'config'), { recursive: true });
    writeFileSync(path.join(root, 'app', 'config', file), code);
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

  it('loads what plain Node cannot: path aliases, enums, no extensions', async () => {
    writeFileSync(
      path.join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { paths: { '@/app/*': ['./app/*'] } },
      }),
    );
    writeConfig(`export enum Region { Main = 'eu-west-1' }`, 'region.ts');
    writeConfig(`export const profile = 'dev';`, 'profile.ts');
    writeConfig(`
      import { Region } from '@/app/config/region';
      import { profile } from './profile';
      export const app = {
        global: { envKeys: ['REGION', 'PROFILE'] },
        stage: { envKeys: [] },
        stages: { default: { params: { REGION: Region.Main, PROFILE: profile } } },
      };`);
    // In a real Node process: in this one, Vite loads such a config by itself.
    const url = pathToFileURL('src/cli/dev/env.ts').href;
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { seedEnvForStage } = await import(${JSON.stringify(url)});
        await seedEnvForStage(process.cwd(), 'dev', false);
        const { REGION, PROFILE } = process.env;
        console.log(JSON.stringify({ REGION, PROFILE }));`,
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(JSON.parse(out)).toEqual({ REGION: 'eu-west-1', PROFILE: 'dev' });
  });

  // The CommonJS build can't load a config on Node 22.19.0, which we support.
  it("uses the ES module build of the project's tsx", async () => {
    const app = path.join(root, 'app-with-own-tsx');
    const api = path.join(app, 'node_modules', 'tsx', 'api');
    mkdirSync(api, { recursive: true });
    writeFileSync(
      path.join(api, '..', 'package.json'),
      JSON.stringify({
        exports: {
          './esm/api': {
            import: './api/index.mjs',
            require: './api/index.cjs',
          },
        },
      }),
    );
    const build = (region: string) =>
      `tsImport = () => ({ app: {
        global: { envKeys: ['REGION'] },
        stage: { envKeys: [] },
        stages: { default: { params: { REGION: '${region}' } } },
      } });`;
    writeFileSync(path.join(api, 'index.cjs'), `exports.${build('cjs')}`);
    writeFileSync(path.join(api, 'index.mjs'), `export const ${build('esm')}`);
    await seedEnvForStage(app, 'dev', false);
    expect(seeded()).toEqual({ REGION: 'esm', STAGE: 'dev' });
  });

  it("warns when the config can't be loaded, and seeds STAGE", async () => {
    process.env.STAGE = '';
    writeConfig(`throw new Error('bad config');`);
    await seedEnvForStage(root, 'dev', false);
    expect(seeded()).toEqual({ STAGE: 'dev' });
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'bad config');
  });
});
