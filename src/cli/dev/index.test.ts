/* REQUIREMENTS ADDRESSED (TEST)
- #53: `smoz dev` establishes the AWS session after env seeding and before
  the backend starts, only when it starts one, and refreshes it before each
  backend restart. Runs don't overlap, and no backend starts after a stop.
*/
import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, step, hold, backend, watcher } = vi.hoisted(() => {
  const calls: string[] = [];
  /** An async function that records `name`. */
  const step = (name: string) => () => {
    calls.push(name);
    return Promise.resolve();
  };
  /** Makes a restart take as long as this promise. */
  const hold: { restart?: Promise<void> | undefined } = {};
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
  const watcher: { current?: EventEmitter } = {};
  return { calls, step, hold, backend, watcher };
});

vi.mock('chokidar', () => ({
  default: {
    watch: () =>
      (watcher.current = Object.assign(new EventEmitter(), {
        close: step('unwatch'),
      })),
  },
}));
vi.mock('./env', () => ({
  resolveStage: () => 'dev',
  seedEnvForStage: step('seed'),
}));
vi.mock('../register', () => ({
  runRegister: () => {
    calls.push('register');
    return Promise.resolve({ wrote: ['x'] });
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
  const start = async (local: LocalMode, refresh = step('refresh')) => {
    const done = runDev('/app', {
      register: true,
      openapi: false,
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
      watcher.current?.emit('change');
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
    watcher.current?.emit('change');
    await vi.waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    watcher.current?.emit('change');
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

    // Stopped during the second refresh: no restart after it.
    stop();
    await done;
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.filter((c) => c === 'restart inline')).toHaveLength(1);
  });

  it('a stop during a restart closes the child it starts', async () => {
    const { done } = await start('offline', () => {
      calls.push('refresh');
      // The restart starts right after this.
      setTimeout(stop, 0);
      return Promise.resolve();
    });
    hold.restart = new Promise((resolve) => setTimeout(resolve, 20));
    watcher.current?.emit('change');
    await done;
    await vi.waitFor(() => {
      expect(calls.at(-1)).toBe('close offline');
      expect(calls.indexOf('restarted offline')).toBeGreaterThan(0);
    });
    expect(calls.lastIndexOf('close offline')).toBeGreaterThan(
      calls.indexOf('restarted offline'),
    );
  });
});
