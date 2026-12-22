/* REQUIREMENTS ADDRESSED (TEST)
- #53: `smoz dev` establishes the AWS session after env seeding and before
  the backend starts, only when it starts one, and refreshes it before each
  backend restart. Runs don't overlap, and no backend starts after a stop.
- #55: a change re-runs the tasks and restarts the backend, also when the
  openapi task or a restart fails. Nothing runs after a stop, also when the
  signal comes while a task blocks the event loop.
*/
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, step, hold, tasks, backend, watcher } = vi.hoisted(() => {
  const calls: string[] = [];
  /** An async function that records `name`. */
  const step = (name: string) => () => {
    calls.push(name);
    return Promise.resolve();
  };
  /** Makes a restart take as long as this promise. */
  const hold: { restart?: Promise<void> | undefined } = {};
  /** What the tasks answer. */
  const tasks = {
    wrote: ['x'],
    openapi: () => Promise.resolve(true),
  };
  const backend = (kind: string) => () => {
    calls.push(`launch ${kind}`);
    return Promise.resolve({
      restart: async () => {
        calls.push(`restart ${kind}`);
        if (!hold.restart) return;
        await hold.restart;
        calls.push(`restarted ${kind}`);
      },
      close: step(`close ${kind}`),
    });
  };
  const watcher = { change: (): void => undefined };
  return { calls, step, hold, tasks, backend, watcher };
});

vi.mock('./watch', () => ({
  watchFunctions: (_root: string, onChange: () => void) => {
    watcher.change = onChange;
    return { close: step('unwatch') };
  },
}));
vi.mock('./env', () => ({
  resolveStage: () => 'dev',
  seedEnvForStage: step('seed'),
}));
vi.mock('../register', () => ({
  runRegister: () => {
    calls.push('register');
    return Promise.resolve({ wrote: tasks.wrote });
  },
}));
vi.mock('../openapi', () => ({
  runOpenapi: () => {
    calls.push('openapi');
    return tasks.openapi();
  },
}));
vi.mock('./inline', () => ({ launchInline: backend('inline') }));
vi.mock('../local/offline', () => ({ launchOffline: backend('offline') }));

import { type LocalMode, runDev } from './index';

describe('runDev AWS session', () => {
  const handlers = new Map<string | symbol, () => void>();
  const stop = () => handlers.get('SIGINT')?.();
  beforeEach(() => {
    calls.length = 0;
    handlers.clear();
    hold.restart = undefined;
    tasks.wrote = ['x'];
    tasks.openapi = () => Promise.resolve(true);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(process, 'on').mockImplementation((event, listener) => {
      handlers.set(event, listener as () => void);
      return process;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Start dev and wait until it handles signals (its last start-up step). */
  const start = async (
    local: LocalMode,
    refresh = step('refresh'),
    openapi = false,
  ) => {
    const done = runDev('/app', {
      register: true,
      openapi,
      local,
      aws: { establish: step('establish'), refresh },
    });
    await vi.waitFor(() => {
      expect(handlers.has('SIGTERM')).toBe(true);
    });
    return { done };
  };

  it.each(['inline', 'offline'] as const)(
    '%s: establishes before the launch, refreshes before a restart',
    async (kind) => {
      const { done } = await start(kind);
      expect(calls).toEqual([
        'seed',
        'establish',
        'register',
        `launch ${kind}`,
      ]);

      calls.length = 0;
      watcher.change();
      await vi.waitFor(() => {
        expect(calls).toEqual(['register', 'refresh', `restart ${kind}`]);
      });
      stop();
      await done;
    },
  );

  it('local false: needs no session', async () => {
    const { done } = await start(false);
    expect(calls).toEqual(['seed', 'register']);
    stop();
    await done;
  });

  it('a change during a refresh waits for that restart', async () => {
    let finish: () => void = () => undefined;
    const refresh = vi.fn(() => {
      calls.push('refresh');
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const { done } = await start('inline', refresh);
    calls.length = 0;
    watcher.change();
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    watcher.change();
    // Longer than the 250 ms debounce.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(calls).toEqual(['register', 'refresh']);

    finish();
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(2);
    });
    expect(calls).toEqual([
      'register',
      'refresh',
      'restart inline',
      'register',
      'refresh',
    ]);

    // Stopped during the second refresh, with another run queued: neither
    // that restart nor the queued run happens.
    watcher.change();
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Nor one still waiting for the debounce.
    watcher.change();
    calls.length = 0;
    stop();
    await done;
    finish();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(calls).toEqual(['unwatch', 'close inline', 'close inline']);
  });

  it('a burst of changes runs the tasks once', async () => {
    const { done } = await start('inline');
    calls.length = 0;
    watcher.change();
    watcher.change();
    // Longer than two 250 ms debounces.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(calls).toEqual(['register', 'refresh', 'restart inline']);
    stop();
    await done;
  });

  it.each([
    ['inline', true, ['refresh', 'restart inline']],
    ['inline', false, []],
    ['offline', true, []],
  ] as const)(
    '%s, no register change, openapi changed %s: then %j',
    async (kind, changed, then) => {
      tasks.wrote = [];
      tasks.openapi = () => Promise.resolve(changed);
      const { done } = await start(kind, step('refresh'), true);
      calls.length = 0;
      watcher.change();
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(calls).toEqual(['register', 'openapi', ...then]);
      stop();
      await done;
    },
  );

  it('restarts for a register change when openapi fails', async () => {
    tasks.openapi = () => Promise.reject(new Error('openapi failed'));
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const { done } = await start('offline', step('refresh'), true);
    calls.length = 0;
    watcher.change();
    await vi.waitFor(() => {
      expect(calls).toEqual([
        'register',
        'openapi',
        'refresh',
        'restart offline',
      ]);
    });
    expect(error).toHaveBeenCalledWith('[dev] task error:', 'openapi failed');
    stop();
    await done;
  });

  it('tries a failed restart again on the next change', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const { done } = await start('inline');
    const failed = Promise.reject(new Error('no tsx'));
    // It rejects before the restart awaits it.
    failed.catch(() => undefined);
    hold.restart = failed;
    watcher.change();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith('[dev] restart error:', 'no tsx');
    });

    // The next change restarts it, even with nothing new to write.
    hold.restart = undefined;
    tasks.wrote = [];
    calls.length = 0;
    watcher.change();
    await vi.waitFor(() => {
      expect(calls).toEqual(['register', 'refresh', 'restart inline']);
    });
    // Once restarted, a change with nothing to write doesn't restart it again.
    calls.length = 0;
    watcher.change();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(calls).toEqual(['register']);
    stop();
    await done;
  });

  // Windows can't send a process a signal it can handle.
  it.skipIf(process.platform === 'win32')(
    'a stop while openapi blocks: no refresh and no restart',
    async () => {
      const { done } = await start('inline', step('refresh'), true);
      // `process.on` is mocked, so that a real SIGINT can't end the test run.
      process.addListener('SIGUSR2', stop);
      tasks.openapi = async () => {
        // Like the real task, block right after file I/O: from there a signal
        // takes one turn longer to arrive.
        await readFile(import.meta.filename);
        spawnSync('sh', ['-c', `kill -USR2 ${String(process.pid)}`]);
        return true;
      };
      calls.length = 0;
      watcher.change();
      await done;
      await new Promise((resolve) => setTimeout(resolve, 50));
      process.removeListener('SIGUSR2', stop);
      expect(calls).toEqual(['register', 'openapi', 'unwatch', 'close inline']);
    },
  );

  it('a stop during a restart closes the child it starts', async () => {
    let finish: () => void = () => undefined;
    hold.restart = new Promise((resolve) => {
      finish = resolve;
    });
    const { done } = await start('offline');
    calls.length = 0;
    watcher.change();
    await vi.waitFor(() => {
      expect(calls).toContain('restart offline');
    });
    stop();
    await done;
    finish();
    await vi.waitFor(() => {
      expect(calls.slice(-3)).toEqual([
        'close offline',
        'restarted offline',
        'close offline',
      ]);
    });
  });
});
