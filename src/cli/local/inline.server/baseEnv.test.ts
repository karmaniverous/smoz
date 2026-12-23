import { describe, expect, it } from 'vitest';

import { baseEnv } from './baseEnv';

describe('baseEnv', () => {
  it('passes on AWS access and system names, and nothing else', () => {
    const passed = {
      AWS_ACCESS_KEY_ID: 'k',
      AWS_ENDPOINT_URL: 'http://a',
      AWS_ENDPOINT_URL_DYNAMODB: 'http://b',
      PATH: '/bin',
    };
    const source = {
      ...passed,
      AWS_LAMBDA_FUNCTION_NAME: 'x',
      AWS_LOCAL_PROFILE: 'x',
      AWS_ENDPOINT_URLS: 'x',
      HOME: '',
      NODE_OPTIONS: 'x',
      LEAK: 'x',
    };
    expect(baseEnv(source)).toEqual(passed);
  });

  it('finds a name in the case Windows uses', () => {
    expect(baseEnv({ Path: 'C:\\bin', SYSTEMROOT: 'C:\\Windows' })).toEqual({
      PATH: 'C:\\bin',
      SystemRoot: 'C:\\Windows',
    });
  });

  it.each([
    [{ AWS_REGION: 'a', AWS_DEFAULT_REGION: 'b' }, 'c', 'a', 'b'],
    [{ AWS_REGION: 'a' }, 'c', 'a', 'a'],
    [{ AWS_DEFAULT_REGION: 'b' }, 'c', 'b', 'b'],
    [{}, 'c', 'c', 'c'],
  ])('region from %j, else %s', (source, region, used, fallback) => {
    expect(baseEnv(source, region)).toEqual({
      AWS_REGION: used,
      AWS_DEFAULT_REGION: fallback,
    });
  });
});
