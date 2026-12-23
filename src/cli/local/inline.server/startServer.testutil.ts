/**
 * Test helper: runs the inline dev server as `smoz dev` does, in a child
 * process under tsx.
 *
 * @module
 */
import { spawn } from 'node:child_process';
import path from 'node:path';

import { resolveTsxCommand } from '@/src/cli/dev/inline';

/** A running inline server. */
export interface InlineServer {
  /** Base URL, without a trailing slash. */
  url: string;
  /** Everything the server has printed so far. */
  stdout: () => string;
  stderr: () => string;
  close: () => Promise<void>;
}

/**
 * Start the server on a free port and wait until it listens.
 *
 * @param root - the app's root
 * @param env - variables on top of this process's
 */
export const startServer = async (
  root: string,
  env: NodeJS.ProcessEnv = {},
): Promise<InlineServer> => {
  const { cmd, args, shell } = resolveTsxCommand(
    process.cwd(),
    path.resolve('src/cli/local/inline.server/index.ts'),
  );
  const child = spawn(cmd, args, {
    cwd: root,
    shell,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      SMOZ_PORT: '0',
      SMOZ_VERBOSE: '1',
      SMOZ_STAGE: 'dev',
      ...env,
    },
  });
  let out = '';
  let err = '';
  child.stderr.on('data', (d: Buffer) => {
    err += d.toString('utf8');
  });
  const port = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out waiting for the inline server:\n${err}`));
    }, 20000);
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8');
      const found = /listening on http:\/\/localhost:(\d+)/i.exec(out)?.[1];
      if (!found) return;
      clearTimeout(timer);
      resolve(found);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Inline server exited (code ${String(code)}):\n${err}`));
    });
  });
  return {
    url: `http://localhost:${port}`,
    stdout: () => out,
    stderr: () => err,
    close: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => {
          resolve();
        });
        child.kill('SIGTERM');
        // Safety timeout to avoid hanging in CI
        setTimeout(resolve, 1500);
      }),
  };
};
