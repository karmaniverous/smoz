/* REQUIREMENTS ADDRESSED (TEST)
- #53: `smoz dev` asks the host's aws plugin for the AWS session according to
  the mode (auto, always, never), refreshes it on restart, and under `auto`
  never leaves the environment worse than it was or stops dev.
*/
import { GetDotenvCli } from '@karmaniverous/get-dotenv/cliHost';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AwsMode, createDevAwsSession } from './aws';

type Session = {
  context: {
    profile?: string;
    region?: string;
    credentials?: { accessKeyId: string; secretAccessKey: string };
  };
  env: Record<string, string | undefined>;
};

const ensureAwsSession = vi.hoisted(() =>
  vi.fn<
    (cli: unknown, opts: { refresh: boolean }) => Promise<Session | undefined>
  >(),
);
vi.mock('@karmaniverous/get-dotenv/plugins/aws', () => ({ ensureAwsSession }));

/** Like the real function: apply `env` to `process.env`, then return. */
const establishes = (session: Session) => () => {
  for (const [k, v] of Object.entries(session.env)) vi.stubEnv(k, v);
  return Promise.resolve(session);
};

const withKeys = (id: string): Session => ({
  context: {
    region: 'us-east-1',
    credentials: { accessKeyId: id, secretAccessKey: 's' },
  },
  env: {
    AWS_PROFILE: undefined,
    AWS_ACCESS_KEY_ID: id,
    AWS_SECRET_ACCESS_KEY: 's',
    AWS_REGION: 'us-east-1',
  },
});
const withoutKeys: Session = {
  context: { profile: 'missing', region: 'us-east-1' },
  env: {
    AWS_PROFILE: 'missing',
    AWS_ACCESS_KEY_ID: undefined,
    AWS_SECRET_ACCESS_KEY: undefined,
    AWS_REGION: 'us-east-1',
  },
};

const cli = new GetDotenvCli('host', { importMetaUrl: import.meta.url });
const create = (mode: AwsMode) => createDevAwsSession(cli, mode, true);
const logged = () =>
  vi
    .mocked(console.log)
    .mock.calls.map(([m]) => String(m))
    .join('\n');

describe('createDevAwsSession', () => {
  beforeEach(() => {
    ensureAwsSession.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const k of Object.keys(process.env))
      if (k.startsWith('AWS_')) vi.stubEnv(k, undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('auto: establishes once and renews the keys on refresh', async () => {
    ensureAwsSession
      .mockImplementationOnce(establishes(withKeys('first')))
      .mockImplementationOnce(establishes(withKeys('second')));
    const aws = create('auto');
    await aws.establish();
    expect(process.env.AWS_ACCESS_KEY_ID).toBe('first');
    // The session's own keys don't count as ambient ones.
    await aws.refresh();
    expect(process.env.AWS_ACCESS_KEY_ID).toBe('second');
    expect(ensureAwsSession.mock.calls).toEqual([
      [cli, { refresh: false }],
      [cli, { refresh: true }],
    ]);
    // Never print credentials.
    expect(logged()).toContain('session ready');
    expect(logged()).not.toMatch(/first|second/);
  });

  it.each([
    ['static keys', { AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 's' }],
    ['AWS_PROFILE', { AWS_PROFILE: 'mine' }],
  ])('auto: leaves %s already in the environment alone', async (_, env) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const aws = create('auto');
    await aws.establish();
    await aws.refresh();
    expect(ensureAwsSession).not.toHaveBeenCalled();
    expect(process.env).toMatchObject(env);
  });

  it('auto keeps an AWS_REGION already set, always does not', async () => {
    vi.stubEnv('AWS_REGION', 'us-west-2');
    ensureAwsSession.mockImplementation(establishes(withKeys('k')));
    const aws = create('auto');
    await aws.establish();
    // The session has set AWS_REGION by now; the first value still counts.
    await aws.refresh();
    await create('always').establish();
    expect(ensureAwsSession.mock.calls.map(([, o]) => o)).toEqual([
      { refresh: false, overrides: { region: 'us-west-2' } },
      { refresh: true, overrides: { region: 'us-west-2' } },
      { refresh: false },
    ]);
  });

  it('auto: an access key id without its secret is not static keys', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'half');
    ensureAwsSession.mockImplementation(establishes(withKeys('session')));
    await create('auto').establish();
    expect(process.env.AWS_ACCESS_KEY_ID).toBe('session');
  });

  it('auto: a failed login warns, and a restart tries again', async () => {
    ensureAwsSession.mockRejectedValueOnce(new Error('aws sso login failed'));
    const aws = create('auto');
    await aws.establish();
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      'aws sso login failed',
    );
    ensureAwsSession.mockImplementation(establishes(withKeys('later')));
    await aws.refresh();
    expect(process.env.AWS_ACCESS_KEY_ID).toBe('later');
  });

  it('auto: does nothing without an aws plugin, also on restart', async () => {
    ensureAwsSession.mockResolvedValue(undefined);
    const aws = create('auto');
    await aws.establish();
    await aws.refresh();
    expect(ensureAwsSession).toHaveBeenCalledTimes(1);
  });

  it('always: replaces static keys, and keeps a session without credentials', async () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'ambient');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 's');
    ensureAwsSession.mockImplementation(establishes(withoutKeys));
    await create('always').establish();
    expect(process.env.AWS_PROFILE).toBe('missing');
    expect(process.env.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      'no credentials found (profile=missing)',
    );
  });

  it('always: fails without an aws plugin, and on a failed login', async () => {
    ensureAwsSession.mockResolvedValueOnce(undefined);
    await expect(create('always').establish()).rejects.toThrow(
      /mounts no aws plugin/,
    );
    ensureAwsSession.mockRejectedValueOnce(new Error('aws sso login failed'));
    await expect(create('always').establish()).rejects.toThrow(
      'aws sso login failed',
    );
  });

  it('always: a failed refresh warns and does not throw', async () => {
    ensureAwsSession.mockImplementationOnce(establishes(withKeys('first')));
    const aws = create('always');
    await aws.establish();
    ensureAwsSession.mockRejectedValueOnce(new Error('expired'));
    await aws.refresh();
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain('expired');
    expect(process.env.AWS_ACCESS_KEY_ID).toBe('first');
  });

  it('never: asks for nothing', async () => {
    const aws = create('never');
    await aws.establish();
    await aws.refresh();
    expect(ensureAwsSession).not.toHaveBeenCalled();
  });
});
