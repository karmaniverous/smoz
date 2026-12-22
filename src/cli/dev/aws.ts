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
 * - `auto`: when the host mounts an `aws` plugin and the environment has
 *   neither static keys nor `AWS_PROFILE` yet. It only adds what is missing
 *   (an `AWS_REGION` already set stays) and never stops `dev`: without
 *   credentials, the environment stays as it was.
 * - `always`: the plugin's session, whatever is set already. Fails without an
 *   `aws` plugin or when the login fails.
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

/** What the environment already tells an AWS SDK to use, if anything. */
const ambientCredentials = (): string | undefined => {
  const { AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_PROFILE } = process.env;
  if (AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY) return 'static keys';
  return AWS_PROFILE ? 'AWS_PROFILE' : undefined;
};

/**
 * Take a snapshot of the `AWS_*` variables.
 *
 * @returns a function that puts all of them back, removing any added since
 */
const snapshotAwsEnv = (): (() => void) => {
  const entries = () =>
    Object.entries(process.env).filter(([k]) => k.startsWith('AWS_'));
  const before = entries();
  return () => {
    for (const [key] of entries()) Reflect.deleteProperty(process.env, key);
    for (const [key, value] of before) process.env[key] = value;
  };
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
  // Read before the first session, which sets AWS_REGION itself.
  let region: string | undefined;
  const log = (message: string) => {
    if (verbose) console.log(`[dev] aws: ${message}`);
  };

  /** Returns false when the host mounts no `aws` plugin. */
  const resolve = async (refresh: boolean): Promise<boolean> => {
    const restore = snapshotAwsEnv();
    try {
      const session = await ensureAwsSession(cli, {
        refresh,
        ...(region ? { overrides: { region } } : {}),
      });
      if (!session) return false;
      const { profile, credentials } = session.context;
      if (credentials) {
        log(
          `session ready (profile=${profile ?? '-'} region=${session.context.region ?? '-'})`,
        );
      } else if (mode === 'auto') {
        // A profile without credentials would hide the ones the backend may
        // find itself (an instance role).
        restore();
        log('no credentials found; environment unchanged');
      } else {
        console.warn(
          `[dev] aws: no credentials found (profile=${profile ?? '-'})`,
        );
      }
      return true;
    } catch (e) {
      // A failed refresh leaves the plugin's last session in process.env,
      // which `auto` may have turned down.
      if (mode === 'auto') restore();
      throw e;
    }
  };

  const warn = (e: unknown) => {
    console.warn(
      `[dev] aws: ${(e as Error).message}; continuing without a new session`,
    );
  };

  return {
    establish: async () => {
      if (mode === 'never') return;
      if (mode === 'auto') {
        const ambient = ambientCredentials();
        if (ambient) {
          log(`using the ${ambient} already in the environment`);
          return;
        }
        region = process.env.AWS_REGION;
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
