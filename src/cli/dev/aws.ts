/**
 * The AWS session of `smoz dev`: asks the host's get-dotenv `aws` plugin for
 * it (`ensureAwsSession`), so the local backend gets credentials and a region
 * without an `aws -c` wrapper (#53). Writes `process.env`, which the backend's
 * child process inherits. May run the AWS CLI, including `aws sso login`.
 *
 * @module
 */
import type { GetDotenvCliPublic } from '@karmaniverous/get-dotenv/cliHost';
import { ensureAwsSession } from '@karmaniverous/get-dotenv/plugins/aws';

import type { SmozPluginConfig } from './config';

/**
 * When `smoz dev` establishes the session.
 * - `auto`: when the host mounts an `aws` plugin and the environment has no
 *   static keys yet. It never stops `dev`: without credentials, the
 *   environment stays as it was.
 * - `always`: replaces static keys too, and fails without an `aws` plugin or
 *   when the login fails.
 * - `never`: not at all.
 */
export type AwsMode = NonNullable<SmozPluginConfig['aws']>;

/** The session of one `smoz dev` run. */
export interface DevAwsSession {
  /** Establish the session. Call once, before the backend starts. */
  establish: () => Promise<void>;
  /**
   * Resolve the session again, so that a restarted backend doesn't get
   * expired keys. Never throws. Does nothing unless `establish` asked the
   * `aws` plugin for a session.
   */
  refresh: () => Promise<void>;
}

const hasStaticKeys = (): boolean =>
  !!process.env.AWS_ACCESS_KEY_ID && !!process.env.AWS_SECRET_ACCESS_KEY;

/** Set `process.env[key]` back to its value in `before` for each key. */
const restoreEnv = (before: NodeJS.ProcessEnv, keys: string[]): void => {
  for (const key of keys) {
    const value = before[key];
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else process.env[key] = value;
  }
};

/**
 * Create the AWS session of a `smoz dev` run. Resolves nothing yet.
 *
 * @param cli - any command of the host
 * @param mode - when to establish the session
 * @param verbose - log what was decided
 */
export const createDevAwsSession = (
  cli: GetDotenvCliPublic,
  mode: AwsMode,
  verbose: boolean,
): DevAwsSession => {
  let active = false;
  const log = (message: string) => {
    if (verbose) console.log(`[dev] aws: ${message}`);
  };

  /** Returns false when the host mounts no `aws` plugin. */
  const resolve = async (refresh: boolean): Promise<boolean> => {
    const before = { ...process.env };
    const session = await ensureAwsSession(cli, { refresh });
    if (!session) return false;
    const { profile, region, credentials } = session.context;
    if (!credentials && mode === 'auto') {
      // A profile without credentials would hide the ones the backend may
      // find itself (another profile, an instance role).
      restoreEnv(before, Object.keys(session.env));
      log('no credentials found; environment unchanged');
    } else {
      log(
        `session ready (profile=${profile ?? '-'} region=${region ?? '-'} ` +
          `credentials=${credentials ? 'yes' : 'no'})`,
      );
    }
    return true;
  };

  const warn = (e: unknown) => {
    console.warn(
      `[dev] aws: ${(e as Error).message}; continuing without a new session`,
    );
  };

  return {
    establish: async () => {
      if (mode === 'never') return;
      if (mode === 'auto' && hasStaticKeys()) {
        log('using the static keys already in the environment');
        return;
      }
      try {
        active = await resolve(false);
      } catch (e) {
        if (mode === 'always') throw e;
        // Still active: a later restart tries again.
        active = true;
        warn(e);
        return;
      }
      if (active) return;
      if (mode === 'always')
        throw new Error(
          'smoz dev: an AWS session was required (--aws, or plugins.smoz.aws "always"), but this CLI mounts no aws plugin.',
        );
      log('no aws plugin mounted; no session');
    },
    refresh: async () => {
      if (!active) return;
      try {
        await resolve(true);
      } catch (e) {
        warn(e);
      }
    },
  };
};
