/* REQUIREMENTS ADDRESSED (TEST)
- #58: under `smoz dev --local offline` each function gets what a deploy
  assigns to it, plus the localEnvKeys; serverless-offline's localEnvironment
  doesn't undo that. Outside `smoz dev` the service isn't touched.
*/
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOCAL_ENV_KEYS_VAR } from './functionEnv';
import {
  applyOfflineEnv,
  OFFLINE_ENV_READY,
  type OfflineService,
} from './offlineEnv';

const service = (): OfflineService => ({
  provider: { environment: { STAGE: 'dev', QUEUE: { Ref: 'Queue' } } },
  functions: {
    a: { environment: { OWN: 1, STAGE: 'own' } },
    b: {},
  },
  custom: {
    'serverless-offline': {
      localEnvironment: true,
      useInProcess: true,
      httpPort: 1,
    },
  },
});

describe('applyOfflineEnv', () => {
  const warn = vi.spyOn(console, 'warn');
  beforeEach(() => {
    warn.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const printed = () => warn.mock.calls.map(([text]) => String(text));

  it('changes nothing outside smoz dev', () => {
    const s = service();
    applyOfflineEnv(s, { LEAK: '1' });
    expect(s).toEqual(service());
    expect(warn).not.toHaveBeenCalled();
  });

  it("sets each function's environment, and only there", () => {
    const s = service();
    applyOfflineEnv(s, {
      [LOCAL_ENV_KEYS_VAR]: '["DB_URL"]',
      DB_URL: 'http://localhost',
      LEAK: '1',
    });
    expect(s).toEqual({
      provider: { environment: {} },
      functions: {
        a: {
          environment: { OWN: '1', STAGE: 'own', DB_URL: 'http://localhost' },
        },
        b: { environment: { STAGE: 'dev', DB_URL: 'http://localhost' } },
      },
      custom: {
        'serverless-offline': {
          localEnvironment: false,
          useInProcess: false,
          httpPort: 1,
        },
      },
    });
    expect(printed()).toEqual([
      expect.stringContaining('localEnvironment'),
      expect.stringContaining('useInProcess'),
      expect.stringContaining('QUEUE (every function)'),
      OFFLINE_ENV_READY,
    ]);
  });

  it('says nothing about options that are off', () => {
    const custom = { 'serverless-offline': { useInProcess: false } };
    applyOfflineEnv({ provider: {}, custom }, { [LOCAL_ENV_KEYS_VAR]: '[]' });
    expect(printed()).toEqual([OFFLINE_ENV_READY]);
  });

  it('reads process.env by default, and accepts a service without functions', () => {
    vi.stubEnv(LOCAL_ENV_KEYS_VAR, '[]');
    applyOfflineEnv({ provider: {} });
    expect(printed()).toEqual([OFFLINE_ENV_READY]);
  });
});
