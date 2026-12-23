import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const { spawnSync } = vi.hoisted(() => ({ spawnSync: vi.fn() }));
vi.mock('node:child_process', () => ({ spawnSync }));

import { LOCAL_ENV_KEYS_VAR } from '@/src/serverless/functionEnv';
import type { OfflineService } from '@/src/serverless/offlineEnv';
import SmozPlugin from '@/src/serverless/plugin';

const registerHooks = [
  'before:package:initialize',
  'before:deploy:function:initialize',
  'before:deploy:deploy',
] as const;

const offlineHook = 'before:offline:start:init';

const runHook = (
  name: (typeof registerHooks)[number] | typeof offlineHook,
  service: OfflineService = { provider: {} },
): void => {
  const hook = new SmozPlugin({ service }).hooks[name];
  if (!hook) throw new Error(`missing hook ${name}`);
  hook();
};

describe('serverless/plugin', () => {
  afterEach(() => {
    spawnSync.mockReset();
  });

  it('registers expected hooks', () => {
    const { hooks } = new SmozPlugin({ service: { provider: {} } });
    expect(Object.keys(hooks).sort()).toEqual(
      [...registerHooks, offlineHook].sort(),
    );
  });

  it.each(registerHooks)(
    '%s runs `smoz register` with the packaged CLI',
    (name) => {
      spawnSync.mockReturnValue({ status: 0 });
      runHook(name);
      expect(spawnSync).toHaveBeenCalledWith(
        process.execPath,
        [path.resolve(__dirname, '../cli/index.mjs'), 'register'],
        { stdio: 'inherit', shell: false },
      );
    },
  );

  it('throws with the exit code when register fails', () => {
    spawnSync.mockReturnValue({ status: 2 });
    expect(() => {
      runHook('before:package:initialize');
    }).toThrow('smoz register failed (exit code 2)');
  });

  it('reports an unknown exit code when register is killed', () => {
    spawnSync.mockReturnValue({ status: null });
    expect(() => {
      runHook('before:deploy:deploy');
    }).toThrow('smoz register failed (exit code unknown)');
  });

  it(`${offlineHook} sets each function's environment, without registering (#58)`, () => {
    vi.stubEnv(LOCAL_ENV_KEYS_VAR, '[]');
    try {
      const service: OfflineService = {
        provider: { environment: { A: '1' } },
        functions: { fn: { environment: { B: 2 } } },
      };
      runHook(offlineHook, service);
      expect(service.functions).toEqual({
        fn: { environment: { A: '1', B: '2' } },
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(spawnSync).not.toHaveBeenCalled();
  });
});
