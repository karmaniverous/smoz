/* REQUIREMENTS ADDRESSED (TEST)
- #53: `smoz dev` in a host that mounts awsPlugin() beside smozPlugin() gives
  the local backend the AWS session, and new keys on a restart. Run against
  the real get-dotenv aws plugin with a stand-in for the AWS CLI.
- `--aws` / `--no-aws` beat `plugins.smoz.aws`, which is `auto` by default;
  a host that mounts the plugin validates it.
*/
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createCli } from '@karmaniverous/get-dotenv/cli';
import { awsPlugin } from '@karmaniverous/get-dotenv/plugins';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runDev = vi.hoisted(() => vi.fn<typeof RunDev>());
vi.mock('@/src/cli/dev/index', () => ({ runDev }));

import type { runDev as RunDev } from '@/src/cli/dev/index';

import { setupSmozCommands, smozPlugin } from './smoz';

// Exports key<n> on its nth export-credentials call; other calls fail. With
// AWS_STUB_FAIL, only that call works.
const awsStub = `#!/bin/sh
echo "$*" >> "$AWS_STUB_LOG"
[ -n "$AWS_STUB_FAIL" ] && [ "$*" != "$AWS_STUB_FAIL" ] && exit 1
case "$*" in
  "configure get region --profile dev") echo eu-west-1 ;;
  "configure get sso_session --profile dev") echo my-sso ;;
  "configure export-credentials --profile dev"*)
    n=$(grep -c export-credentials "$AWS_STUB_LOG")
    echo "{\\"AccessKeyId\\":\\"key$n\\",\\"SecretAccessKey\\":\\"s\\",\\"SessionToken\\":\\"t\\"}" ;;
  *) exit 1 ;;
esac
`;

/** What a child spawned now would inherit. */
const awsEnv = () => ({
  key: process.env.AWS_ACCESS_KEY_ID,
  region: process.env.AWS_REGION,
});

// The stand-in for `aws` is a shell script, which Windows can't run by name.
describe.skipIf(process.platform === 'win32')('smoz dev AWS session', () => {
  let dir: string;
  let log: string;
  const cwd = process.cwd();

  beforeEach(() => {
    runDev.mockReset();
    dir = mkdtempSync(path.join(tmpdir(), 'smoz-dev-aws-'));
    log = path.join(dir, 'aws.log');
    writeFileSync(log, '');
    writeFileSync(path.join(dir, 'aws'), awsStub);
    chmodSync(path.join(dir, 'aws'), 0o755);
    writeFileSync(path.join(dir, 'package.json'), '{"name":"app"}');
    writeFileSync(path.join(dir, '.env'), 'AWS_LOCAL_PROFILE=dev\n');
    for (const k of Object.keys(process.env))
      if (k.startsWith('AWS_')) vi.stubEnv(k, undefined);
    vi.stubEnv('AWS_LOCAL_PROFILE', undefined);
    vi.stubEnv('AWS_STUB_LOG', log);
    vi.stubEnv('PATH', `${dir}${path.delimiter}${process.env.PATH ?? ''}`);
    process.chdir(dir);
  });
  afterEach(() => {
    process.chdir(cwd);
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  const writeConfig = (smoz: Record<string, unknown>) => {
    writeFileSync(
      path.join(dir, 'getdotenv.config.json'),
      JSON.stringify({ plugins: { smoz } }),
    );
  };

  /** Run a host with `aws` beside smoz's commands, mounted or at the root. */
  const run = (args: string[], mounted = true) =>
    createCli({
      alias: 'vc',
      importMetaUrl: import.meta.url,
      compose: (cli) => {
        if (mounted) cli.use(smozPlugin());
        else setupSmozCommands(cli);
        return cli.use(awsPlugin());
      },
    })([...(mounted ? ['smoz'] : []), 'dev', ...args]);

  it.each([
    ['mounted (vc smoz dev)', true],
    ['at the root (smoz dev)', false],
  ])('%s: the backend gets the session', async (_, mounted) => {
    const seen: unknown[] = [];
    runDev.mockImplementation(async (_root, { aws }) => {
      await aws?.establish();
      seen.push(awsEnv());
      await aws?.refresh();
      seen.push(awsEnv());
    });
    await run([], mounted);
    expect(seen).toEqual([
      { key: 'key1', region: 'eu-west-1' },
      { key: 'key2', region: 'eu-west-1' },
    ]);
  });

  /** All AWS_* variables but the stand-in's own. */
  const allAwsEnv = () =>
    Object.fromEntries(
      Object.entries(process.env).filter(
        ([k]) => k.startsWith('AWS_') && !k.startsWith('AWS_STUB_'),
      ),
    );

  it('auto: a refresh without credentials changes nothing', async () => {
    let before: unknown, after: unknown;
    runDev.mockImplementation(async (_root, { aws }) => {
      await aws?.establish();
      before = allAwsEnv();
      vi.stubEnv('AWS_STUB_FAIL', 'nothing');
      await aws?.refresh();
      after = allAwsEnv();
    });
    await run([]);
    expect(before).toMatchObject({
      AWS_ACCESS_KEY_ID: 'key1',
      AWS_REGION: 'eu-west-1',
    });
    expect(after).toEqual(before);
  });

  it('auto: no credentials, then a failed login, change nothing', async () => {
    writeFileSync(
      path.join(dir, 'getdotenv.config.json'),
      JSON.stringify({ plugins: { aws: { loginOnDemand: true } } }),
    );
    // A terminal, not CI: get-dotenv then tries the login, which fails.
    vi.stubEnv('CI', undefined);
    const { isTTY } = process.stdin;
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const seen: unknown[] = [];
    vi.stubEnv('AWS_STUB_FAIL', 'nothing');
    runDev.mockImplementation(async (_root, { aws }) => {
      seen.push(allAwsEnv());
      await aws?.establish();
      seen.push(allAwsEnv());
      // Now the profile is an SSO profile, so the login is tried.
      vi.stubEnv('AWS_STUB_FAIL', 'configure get sso_session --profile dev');
      await aws?.refresh();
      seen.push(allAwsEnv());
    });
    try {
      process.stdin.isTTY = true;
      await run([]);
      expect(warn.mock.calls[0]?.[0]).toContain('sso login failed');
    } finally {
      process.stdin.isTTY = isTTY;
      warn.mockRestore();
    }
    expect(seen).toEqual([
      { AWS_LOCAL_PROFILE: 'dev' },
      { AWS_LOCAL_PROFILE: 'dev' },
      { AWS_LOCAL_PROFILE: 'dev' },
    ]);
  });

  it.each([
    { name: '--no-aws', args: ['--no-aws'], config: { aws: 'always' } },
    { name: 'aws: never', args: [], config: { aws: 'never' } },
  ])('$name: no AWS CLI call', async ({ args, config }) => {
    writeConfig(config);
    runDev.mockImplementation((_root, { aws }) =>
      Promise.resolve(aws?.establish()),
    );
    await run(args);
    expect(runDev).toHaveBeenCalledTimes(1);
    expect(readFileSync(log, 'utf8')).toBe('');
  });

  it('--aws beats aws: never, and replaces static keys', async () => {
    writeConfig({ aws: 'never' });
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'ambient');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 's');
    let seen: unknown;
    runDev.mockImplementation(async (_root, { aws }) => {
      await aws?.establish();
      seen = awsEnv();
    });
    await run(['--aws']);
    expect(seen).toEqual({ key: 'key1', region: 'eu-west-1' });
  });

  it('a mounting host rejects an invalid plugins.smoz.aws', async () => {
    writeConfig({ aws: 'nevr' });
    const stderr = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const { exitCode } = process;
    try {
      await run([]);
      expect(process.exitCode).toBe(1);
      expect(stderr.mock.calls.map(([m]) => String(m)).join('')).toContain(
        "Invalid config for plugin at 'smoz':\naws:",
      );
    } finally {
      process.exitCode = exitCode;
      stderr.mockRestore();
    }
    expect(runDev).not.toHaveBeenCalled();
  });

  it.each([
    [[], true, true],
    [['--no-register'], false, true],
    [['-O'], true, false],
    [['-R', '--no-openapi'], false, false],
    [['-r', '-o'], true, true],
  ])('%j: register %s, openapi %s (#55)', async (args, register, openapi) => {
    await run(args);
    expect(runDev.mock.calls[0]?.[1]).toMatchObject({ register, openapi });
  });

  it.each([true, false])(
    'plugins.smoz.stage reaches dev (mounted: %s)',
    async (mounted) => {
      writeConfig({ stage: 'qa' });
      await run([], mounted);
      expect(runDev.mock.calls[0]?.[1]).toMatchObject({ configStage: 'qa' });
    },
  );
});
