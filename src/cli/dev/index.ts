import { setImmediate as nextTurn } from 'node:timers/promises';

import { launchOffline, type OfflineRunner } from '../local/offline';
import { runOpenapi } from '../openapi';
import { runRegister } from '../register';
import type { DevAwsSession } from './aws';
import { resolveStage, seedEnvForStage } from './env';
import { launchInline } from './inline';
import { watchFunctions } from './watch';
export { resolveTsxCommand } from './inline';

export type LocalMode = false | 'inline' | 'offline';

export const runDev = async (
  root: string,
  opts: {
    register: boolean;
    openapi: boolean;
    local: LocalMode;
    stage?: string;
    /** `plugins.smoz.stage`: used when `stage` is unset. */
    configStage?: string;
    port?: number;
    verbose?: boolean;
    /** AWS session for the local backend (none when omitted). */
    aws?: DevAwsSession;
  },
): Promise<void> => {
  const verbose = !!opts.verbose;
  const stage = resolveStage(opts.stage, opts.configStage, verbose);
  // Seed env with concrete values for the selected stage.
  try {
    await seedEnvForStage(root, stage, verbose);
  } catch (e) {
    if (verbose)
      console.warn('[dev] env seeding warning:', (e as Error).message);
  }
  const modeInitial: LocalMode = opts.local;
  const mode: LocalMode = modeInitial;
  const port = typeof opts.port === 'number' ? opts.port : 0;

  if (verbose) {
    console.log(
      `[dev] options: register=${String(opts.register)} ` +
        `openapi=${String(opts.openapi)} ` +
        `local=${String(mode)} ` +
        `stage=${stage} ` +
        `port=${String(port)}`,
    );
  }

  // Only the local backend needs AWS. After env seeding, so that the session's
  // AWS_* entries win; before the pre-flight tasks, so that they see the same
  // environment as later runs.
  if (mode) await opts.aws?.establish();

  /** Run the enabled tasks. A failure is logged, and dev goes on. */
  const runTasks = async (): Promise<{
    wrote: boolean;
    openapiChanged: boolean;
  }> => {
    // Kept when a later task fails: the next run sees no register change.
    let wrote = false;
    let openapiChanged = false;
    try {
      if (opts.register) {
        const res = await runRegister(root);
        wrote = res.wrote.length > 0;
        console.log(
          wrote ? `Updated:\n - ${res.wrote.join('\n - ')}` : 'No changes.',
        );
      }
      if (opts.openapi) {
        openapiChanged = await runOpenapi(root, { verbose });
      }
    } catch (e) {
      console.error('[dev] task error:', (e as Error).message);
    }
    return { wrote, openapiChanged };
  };
  // Local child (if any)
  let offline: OfflineRunner | undefined;
  let inlineChild: Awaited<ReturnType<typeof launchInline>> | undefined;

  // Resolve the AWS session again first: a long dev run outlives its keys.
  let stopped = false;
  const restartBackend = async (backend: {
    restart: () => Promise<void>;
    close: () => Promise<void>;
  }) => {
    await opts.aws?.refresh();
    // A stop can come during the refresh (a login) or the restart: leave no
    // child running after it.
    if (!stopped) await backend.restart();
    if (stopped) await backend.close();
  };

  /**
   * Whether a stop came during the tasks. The openapi task blocks the event
   * loop: a signal sent meanwhile reaches its handler in the second turn after.
   */
  const stoppedMeanwhile = async () => {
    await nextTurn();
    await nextTurn();
    return stopped;
  };

  const runScheduled = async () => {
    if (stopped) return;
    const { wrote, openapiChanged } = await runTasks();
    if (await stoppedMeanwhile()) return;
    // Local backend refresh
    if (mode === 'offline') {
      // Restart only when route-surface can change (register wrote)
      if (wrote && offline) {
        if (verbose)
          console.log(
            '[dev] restarting serverless-offline (register changed)...',
          );
        await restartBackend(offline);
      }
    } else if (mode === 'inline') {
      // Restart inline only if something material changed
      if (wrote || openapiChanged) {
        if (verbose) console.log('[dev] restarting inline server...');
        // inlineChild is created when mode === 'inline'; guard for safety
        if (inlineChild) await restartBackend(inlineChild);
      }
    }
  };

  // One run at a time: AWS session refreshes must not overlap, and tasks must
  // not read the environment during one.
  let queue = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue.then(runScheduled).catch((e: unknown) => {
        console.error('[dev] restart error:', (e as Error).message);
      });
    }, 250);
  };
  // Pre-flight: run tasks before launching the local backend to avoid an immediate restart
  await runTasks();

  // Local serving
  if (mode === 'offline') {
    offline = await launchOffline(root, { stage, port, verbose });
  } else if (mode === 'inline') {
    // Hard error on failure; no fallback to offline.
    inlineChild = await launchInline(root, { stage, port, verbose });
  }

  if (verbose)
    console.log(
      '[dev] watching: lambda.ts, openapi.ts and serverless.ts under app/functions',
    );
  const watcher = watchFunctions(root, schedule);

  // Keep process alive until SIGINT
  await new Promise<void>((resolve) => {
    const stop = async () => {
      stopped = true;
      try {
        await watcher.close();
        await offline?.close();
        await inlineChild?.close();
      } finally {
        resolve();
      }
    };
    process.on('SIGINT', () => {
      void stop();
    });
    process.on('SIGTERM', () => {
      void stop();
    });
  });
};
