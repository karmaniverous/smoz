import { describe, expect, it } from 'vitest';

import { resolveVariables, type VariableContext } from './variables';

const ctx: VariableContext = {
  stage: 'dev',
  stages: {
    default: { params: { NAME: 'svc', PORT: 80, ON: false, LIST: [1] } },
    dev: { params: { NAME: 'svc-dev', KEY: 'NAME' } },
  },
  config: {
    provider: { region: 'eu-west-1', stage: '${opt:stage}' },
    custom: { loop: '${self:custom.loop}', prefix: '${param:NAME}-x' },
  } as VariableContext['config'],
  source: { FROM_SHELL: 'shell' },
};

describe('resolveVariables', () => {
  it.each([
    ['plain text', 'text', 'text'],
    ['a number', 5, '5'],
    ['a boolean', false, 'false'],
    ["the stage's param", '${param:NAME}', 'svc-dev'],
    ["a default stage's param", '${param:PORT}/${param:ON}', '80/false'],
    ['env', '${env:FROM_SHELL}', 'shell'],
    ['opt and sls stage', '${opt:stage}-${sls:stage}', 'dev-dev'],
    ['the region', '${aws:region}', 'eu-west-1'],
    [
      'self, whose value holds a variable',
      '${self:custom.prefix}',
      'svc-dev-x',
    ],
    ['nested variables', '${param:${param:KEY}}', 'svc-dev'],
    ['a fallback variable', '${env:NOPE, param:NAME}', 'svc-dev'],
    ['a quoted fallback', '${env:NOPE, \'x\'}${env:NOPE, "y"}', 'xy'],
    ['an empty fallback', "${env:NOPE, ''}", ''],
  ])('resolves %s', (_, value, expected) => {
    expect(resolveVariables(value, ctx)).toBe(expected);
  });

  it.each([
    ['a CloudFormation object', { Ref: 'Queue' }],
    ['nothing', undefined],
    ['a param that is not a scalar', '${param:LIST}'],
    ['an unset variable within text', 'a-${env:NOPE}-b'],
    ['an unknown source', '${ssm:/path}'],
    ['another opt', '${opt:region}'],
    ['the account', '${aws:accountId}'],
    ['a path through a scalar', '${self:provider.region.x}'],
    ['a term without a source', '${NAME}'],
    ['an unclosed variable', '${param:NAME'],
    ['a variable that refers to itself', '${self:custom.loop}'],
  ])('has no value for %s', (_, value) => {
    expect(resolveVariables(value, ctx)).toBeUndefined();
  });
});
