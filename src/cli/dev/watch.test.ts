/* REQUIREMENTS ADDRESSED (TEST)
- #55: `smoz dev` sees lambda.ts, openapi.ts and serverless.ts files under
  app/functions being added, changed and removed. Uses the real chokidar, so
  the test fails if chokidar stops accepting what we pass it.
*/
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { FSWatcher } from 'chokidar';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchFunctions } from './watch';

describe('watchFunctions', () => {
  let root: string;
  let watcher: FSWatcher | undefined;
  const onChange = vi.fn();

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'smoz-watch-')));
    onChange.mockReset();
  });
  afterEach(async () => {
    await watcher?.close();
    rmSync(root, { recursive: true, force: true });
  });

  const fnDir = () => path.join(root, 'app', 'functions', 'rest', 'foo', 'get');
  const write = (name: string, content = '') => {
    mkdirSync(fnDir(), { recursive: true });
    writeFileSync(path.join(fnDir(), name), content);
  };
  const start = async () => {
    const w = watchFunctions(root, onChange);
    watcher = w;
    await new Promise<void>((resolve) => {
      w.once('ready', resolve);
    });
  };
  /** Whether a change is reported within 4 s; forgets it afterwards. */
  const reported = async () => {
    const seen = await vi
      .waitUntil(() => onChange.mock.calls.length > 0, { timeout: 4000 })
      .catch(() => false);
    onChange.mockReset();
    return seen;
  };
  /** Longer than a write takes to be reported. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 500));

  it.each(['lambda.ts', 'openapi.ts', 'serverless.ts'])(
    'reports a new, changed and removed %s',
    async (name) => {
      mkdirSync(path.join(root, 'app', 'functions'), { recursive: true });
      await start();
      write(name);
      expect(await reported()).toBe(true);
      write(name, 'export {};');
      expect(await reported()).toBe(true);
      rmSync(path.join(fnDir(), name));
      expect(await reported()).toBe(true);
    },
  );

  it('ignores other files, and files that were there at the start', async () => {
    write('lambda.ts');
    await start();
    write('handler.ts');
    await settle();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('logs a watch error and goes on', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined);
    await start();
    watcher?.emit('error', new Error('no more watches'));
    expect(error).toHaveBeenCalledWith('[dev] watch error:', 'no more watches');
    error.mockRestore();
  });

  it('works when app/functions is created later', async () => {
    mkdirSync(path.join(root, 'app'));
    await start();
    write('lambda.ts');
    expect(await reported()).toBe(true);
  });
});
