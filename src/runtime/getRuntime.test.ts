/* REQUIREMENTS ADDRESSED (TEST)
- #58: code can tell a deployed function from a local run. Emulators set
  Lambda's own variable too, and count as local.
*/
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getRuntime } from './getRuntime';

describe('getRuntime', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['nothing', {}, 'local'],
    ['a function name', { AWS_LAMBDA_FUNCTION_NAME: 'fn' }, 'lambda'],
    [
      'serverless-offline',
      { AWS_LAMBDA_FUNCTION_NAME: 'fn', IS_OFFLINE: 'true' },
      'local',
    ],
    [
      'sam local',
      { AWS_LAMBDA_FUNCTION_NAME: 'fn', AWS_SAM_LOCAL: 'true' },
      'local',
    ],
  ])('with %s set', (_, env, expected) => {
    const names = ['AWS_LAMBDA_FUNCTION_NAME', 'IS_OFFLINE', 'AWS_SAM_LOCAL'];
    for (const name of names)
      vi.stubEnv(name, (env as Record<string, string>)[name]);
    expect(getRuntime()).toBe(expected);
  });
});
