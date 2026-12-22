/**
 * Watch the files `register` and `openapi` read: every `lambda.ts`,
 * `openapi.ts` and `serverless.ts` under `app/functions`. Watches the
 * filesystem until closed.
 *
 * @module
 */
import path from 'node:path';

import { type FSWatcher, watch } from 'chokidar';

const watchedNames = new Set(['lambda.ts', 'openapi.ts', 'serverless.ts']);

/**
 * Call `onChange` when a watched file is added, changed or removed. Watches
 * the directory with a filter, because chokidar takes no globs (since v4).
 *
 * @param root - the project root
 * @param onChange - called once per event; not debounced
 * @returns the watcher; close it to stop
 */
export const watchFunctions = (root: string, onChange: () => void): FSWatcher =>
  watch(path.join(root, 'app', 'functions'), {
    ignored: (file, stats) =>
      stats?.isFile() === true && !watchedNames.has(path.basename(file)),
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
  })
    .on('add', onChange)
    .on('change', onChange)
    .on('unlink', onChange)
    .on('error', (e) => {
      console.error('[dev] watch error:', (e as Error).message);
    });
