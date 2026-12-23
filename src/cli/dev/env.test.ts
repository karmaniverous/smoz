import { afterEach, describe, expect, it, vi } from 'vitest';

import { seedStage } from './env';

describe('seedStage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    [undefined, 'dev', ['[dev] env: STAGE=dev']],
    ['', 'dev', ['[dev] env: STAGE=dev']],
    ['prod', 'prod', []],
  ])('with STAGE %j', (before, after, logged) => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    vi.stubEnv('STAGE', before);
    seedStage('dev', true);
    expect(process.env.STAGE).toBe(after);
    expect(log.mock.calls.flat()).toEqual(logged);
    vi.stubEnv('STAGE', before);
    seedStage('dev', false);
    expect(process.env.STAGE).toBe(after);
    expect(log).toHaveBeenCalledTimes(logged.length);
  });
});
