import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { localPackageBin } from '@/src/cli/util/command';

const fakeChild = () =>
  Object.assign(new EventEmitter(), {
    killed: true,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  });

const spawn = vi.hoisted(() =>
  vi.fn<
    (
      cmd: string,
      args: string[],
      opts: { cwd: string; shell: boolean; env: NodeJS.ProcessEnv },
    ) => EventEmitter
  >(),
);
vi.mock('node:child_process', () => ({ spawn }));

import { launchOffline } from '@/src/cli/local/offline';
import { readLocalEnvKeys } from '@/src/serverless/functionEnv';
import { OFFLINE_ENV_READY } from '@/src/serverless/offlineEnv';

// Skipped if a serverless above the temp dir (e.g. ~/node_modules) would be found.
const noAmbientServerless =
  localPackageBin(tmpdir(), 'serverless') === undefined;

describe('cli/local/offline.launchOffline', () => {
  // An npm workspaces layout: the service is <repo>/packages/service.
  let repo: string;
  let service: string;
  const opts = {
    stage: 'dev',
    port: 3000,
    localEnvKeys: ['DB_URL'],
    verbose: false,
  };
  const offlineArgs = [
    'offline',
    'start',
    '--stage',
    'dev',
    '--httpPort',
    '3000',
  ];

  const writeFile = (file: string, content = '') => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  };

  /** Install serverless v4 (bin `run.js`) under `<repo>/node_modules`. */
  const installServerless = () => {
    const pkgDir = path.join(repo, 'node_modules', 'serverless');
    writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ bin: { serverless: 'run.js', sls: 'run.js' } }),
    );
    writeFile(path.join(pkgDir, 'run.js'));
    return path.join(pkgDir, 'run.js');
  };

  beforeEach(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'smoz-offline-'));
    service = path.join(repo, 'packages', 'service');
    writeFile(path.join(repo, 'package.json'), '{}');
    writeFile(path.join(service, 'package.json'), '{}');
    spawn.mockReset();
    spawn.mockImplementation(fakeChild);
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('runs serverless hoisted to the workspace root with node', async () => {
    const slsJs = installServerless();

    const runner = await launchOffline(service, opts);
    await runner.close();

    expect(spawn).toHaveBeenCalledTimes(1);
    const [cmd, args, spawnOpts] = spawn.mock.calls[0] ?? [];
    expect(cmd).toBe(process.execPath);
    expect(args).toEqual([slsJs, ...offlineArgs]);
    expect(spawnOpts).toMatchObject({ cwd: service, shell: false });
  });

  it.skipIf(!noAmbientServerless)(
    'falls back to serverless on PATH when it is not installed',
    async () => {
      const runner = await launchOffline(service, opts);
      await runner.close();

      expect(spawn).toHaveBeenCalledTimes(1);
      const [cmd, args] = spawn.mock.calls[0] ?? [];
      expect([cmd, ...(args ?? [])].join(' ')).toBe(
        'serverless offline start --stage dev --httpPort 3000',
      );
    },
  );

  it('gives each child the environment of its own launch (#53)', async () => {
    installServerless();
    try {
      vi.stubEnv('AWS_ACCESS_KEY_ID', 'first');
      const runner = await launchOffline(service, opts);
      vi.stubEnv('AWS_ACCESS_KEY_ID', 'second');
      await runner.restart();
      await runner.close();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(spawn.mock.calls.map(([, , o]) => o.env.AWS_ACCESS_KEY_ID)).toEqual([
      'first',
      'second',
    ]);
  });

  it.skipIf(!noAmbientServerless)(
    'looks serverless up again on restart',
    async () => {
      const runner = await launchOffline(service, opts);
      const slsJs = installServerless();
      await runner.restart();
      await runner.close();

      expect(spawn).toHaveBeenCalledTimes(2);
      expect(spawn.mock.calls[1]?.slice(0, 2)).toEqual([
        process.execPath,
        [slsJs, ...offlineArgs],
      ]);
    },
  );

  it("tells smoz's Serverless plugin the localEnvKeys (#58)", async () => {
    await launchOffline(service, opts);
    expect(spawn.mock.calls.map(([, , o]) => readLocalEnvKeys(o.env))).toEqual([
      ['DB_URL'],
    ]);
  });

  it.each([
    ['warns once when', ['Server ready: a', 'Server ready: b'], 1],
    ["doesn't warn unless", [OFFLINE_ENV_READY, 'Server ready: a'], 0],
    [
      "doesn't warn, in one chunk, unless",
      [`${OFFLINE_ENV_READY}\nServer ready`],
      0,
    ],
    ["doesn't warn before the server is ready if", ['starting'], 0],
  ])(
    "%s smoz's Serverless plugin is missing (#58)",
    async (_, chunks, count) => {
      const child = fakeChild();
      spawn.mockReturnValue(child);
      vi.spyOn(process.stderr, 'write').mockReturnValue(true);
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      try {
        await launchOffline(service, opts);
        for (const chunk of chunks)
          child.stderr.emit('data', Buffer.from(chunk));
        const warnings = warn.mock.calls.map(([text]) => String(text));
        expect(warnings).toHaveLength(count);
        for (const text of warnings)
          expect(text).toContain('@karmaniverous/smoz/serverless-plugin');
      } finally {
        vi.restoreAllMocks();
      }
    },
  );
});
