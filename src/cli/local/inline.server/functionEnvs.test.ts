/* REQUIREMENTS ADDRESSED (TEST)
- #58: the inline server gives a function what serverless.ts assigns to it,
  with the stage's values, or envKeys and fnEnvKeys without a serverless.ts.
*/
import { describe, expect, it } from 'vitest';

import { buildFunctionEnvs } from './functionEnvs';
import type { AppLike } from './loaders';
import type { ServerlessConfig } from './variables';

const stages = {
  default: { params: { NAME: 'svc' } },
  dev: { params: { OWN: 'own-dev' } },
};
const app: AppLike = {
  stages,
  environment: { NAME: '${param:NAME}' },
  buildAllServerlessFunctions: () => ({
    a: { environment: { OWN: '${param:OWN}' } },
    b: {},
  }),
};
const build = (
  config: ServerlessConfig | undefined,
  source: NodeJS.ProcessEnv = {},
) =>
  buildFunctionEnvs({
    app,
    config,
    stage: 'dev',
    localEnvKeys: ['DB_URL'],
    source,
  });

describe('buildFunctionEnvs', () => {
  it('uses the app without a serverless.ts', () => {
    const source = { NAME: 'shell', LEAK: 'x', DB_URL: 'db', PATH: '/bin' };
    expect(build(undefined, source)).toEqual({
      envs: {
        a: { PATH: '/bin', NAME: 'svc', OWN: 'own-dev', DB_URL: 'db' },
        b: { PATH: '/bin', NAME: 'svc', DB_URL: 'db' },
      },
    });
  });

  it('uses what serverless.ts sets, its functions as a list too', () => {
    const config = {
      provider: {
        region: 'eu-${param:R}',
        environment: { SHARED: '${param:R}', QUEUE: { Ref: 'Queue' } },
      },
      stages: { default: { params: { R: 'west-1' } } },
      functions: [{ a: { environment: { SHARED: 'own' } } }, { c: {} }],
    };
    const region = { AWS_REGION: 'eu-west-1', AWS_DEFAULT_REGION: 'eu-west-1' };
    const { envs, notice } = build(config);
    expect(envs).toEqual({
      a: { ...region, SHARED: 'own' },
      b: { ...region, SHARED: 'west-1' },
    });
    expect(notice).toContain('QUEUE (every function)');
  });

  it("lets a function's assigned value win over the base", () => {
    const config = { provider: { environment: { AWS_REGION: 'assigned' } } };
    expect(build(config, { AWS_REGION: 'shell' }).envs.b).toEqual({
      AWS_REGION: 'assigned',
      AWS_DEFAULT_REGION: 'shell',
    });
  });

  it('reads an environment given as a variable, and names one it cannot', () => {
    const config = {
      provider: { environment: '${self:custom.env}' },
      custom: { env: { NAME: '${param:NAME}' } },
      functions: { a: { environment: '${file(env.yml)}' } },
      stages,
    };
    const { envs, notice } = build(config);
    expect(envs).toEqual({ a: { NAME: 'svc' }, b: { NAME: 'svc' } });
    expect(notice).toContain('the variables in ${file(env.yml)}');
  });
});
