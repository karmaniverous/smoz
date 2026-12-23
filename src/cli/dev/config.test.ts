/* REQUIREMENTS ADDRESSED (TEST)
- `plugins.smoz` (stage, aws, localEnvKeys) is read from the project's
  getdotenv.config.json when smoz's commands are not a mounted plugin.
- `smoz dev` stage precedence: --stage, plugins.smoz.stage, STAGE, dev.
*/
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readProjectSmozConfig } from './config';
import { resolveStage } from './env';

describe('readProjectSmozConfig', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'smoz-config-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const write = (config: unknown) => {
    writeFileSync(
      path.join(root, 'getdotenv.config.json'),
      JSON.stringify(config),
    );
  };

  it('is empty without the file or the smoz slice', () => {
    expect(readProjectSmozConfig(root)).toEqual({});
    write({ plugins: { aws: { profile: 'dev' } } });
    expect(readProjectSmozConfig(root)).toEqual({});
  });

  it('reads its own keys, and ignores others', () => {
    const smoz = { stage: 'qa', aws: 'never', localEnvKeys: ['DB_URL'] };
    write({ plugins: { smoz: { ...smoz, other: 1 } } });
    expect(readProjectSmozConfig(root)).toEqual(smoz);
  });

  it('names the file and the key of an invalid value', () => {
    write({ plugins: { smoz: { aws: 'nevr' } } });
    expect(() => readProjectSmozConfig(root)).toThrow(
      /Invalid plugins\.smoz in .*getdotenv\.config\.json:[\s\S]*aws/,
    );
  });
});

describe('resolveStage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ['cli', 'config', 'env', 'cli'],
    [undefined, ' config ', 'env', 'config'],
    [undefined, ' ', 'env', 'env'],
    [undefined, undefined, undefined, 'dev'],
  ])('--stage %s, config %s, STAGE %s: %s', (cli, config, env, expected) => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    vi.stubEnv('STAGE', env);
    expect(resolveStage(cli, config, true)).toBe(expected);
    // Verbose names the source.
    expect(log).toHaveBeenCalledWith(expect.stringContaining(expected));
    expect(resolveStage(cli, config, false)).toBe(expected);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
