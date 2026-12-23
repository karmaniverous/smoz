import { describe, expect, it } from 'vitest';

import {
  resolveMap,
  resolveVariables,
  type VariableContext,
} from './variables';

const ctx: VariableContext = {
  stage: 'dev',
  stages: {
    default: { params: { NAME: 'svc', PORT: 80, ON: false, LIST: [1] } },
    dev: { params: { NAME: 'svc-dev', KEY: 'NAME' } },
  },
  config: {
    provider: { region: 'eu-west-1', stage: '${opt:stage}' },
    params: {
      default: { NAME: 'x', OLD: 'old', BOTH: 'old' },
      dev: { NAME: 'x', PORT: 81, BOTH: 'old-dev' },
    },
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
    ["a default stage's param", '${param:PORT}/${param:ON}', '81/false'],
    ["params' stage and default", '${param:BOTH}-${param:OLD}', 'old-dev-old'],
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
    ['an unquoted fallback', '${env:NOPE, 3000}${env:NOPE, true}', '3000true'],
    [
      'text that only looks like a variable',
      'Hi ${name}, ${opt:stage}',
      'Hi ${name}, dev',
    ],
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
    ['a fallback that is no literal', '${env:NOPE, nope}'],
    ['a function call', '${file(x.json)}'],
    ['an unclosed variable', '${param:NAME'],
    ['a variable that refers to itself', '${self:custom.loop}'],
  ])('has no value for %s', (_, value) => {
    expect(resolveVariables(value, ctx)).toBeUndefined();
  });
});

describe('resolveMap', () => {
  it.each([
    ['a map', { A: 1 }, { A: 1 }],
    ['nothing', undefined, {}],
    ['null', null, {}],
    ['a variable', '${self:provider}', ctx.config.provider],
    ['a variable without a map', '${self:provider.region}', undefined],
    ['an unknown variable', '${file(env.yml)}', undefined],
    ['text', 'text', undefined],
  ])('for %s', (_, value, expected) => {
    expect(resolveMap(value, ctx)).toEqual(expected);
  });
});
