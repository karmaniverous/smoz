/* REQUIREMENTS ADDRESSED (TEST)
- #58: a function's local environment is what a deploy assigns to it, plus
  the names in plugins.smoz.localEnvKeys, and nothing else.
*/
import { describe, expect, it } from 'vitest';

import {
  buildFunctionEnv,
  describeMissing,
  LOCAL_ENV_KEYS_VAR,
  readLocalEnvKeys,
} from './functionEnv';

describe('readLocalEnvKeys', () => {
  it('reads the names, and is undefined outside smoz dev', () => {
    expect(readLocalEnvKeys({ [LOCAL_ENV_KEYS_VAR]: '["A","B"]' })).toEqual([
      'A',
      'B',
    ]);
    expect(readLocalEnvKeys({ [LOCAL_ENV_KEYS_VAR]: '[]' })).toEqual([]);
    expect(readLocalEnvKeys({})).toBeUndefined();
  });

  it('rejects anything but a list of names', () => {
    expect(() => readLocalEnvKeys({ [LOCAL_ENV_KEYS_VAR]: '[1]' })).toThrow();
  });
});

describe('buildFunctionEnv', () => {
  const build = (
    assigned: Record<string, unknown>,
    source: NodeJS.ProcessEnv,
    localEnvKeys: string[] = [],
  ) =>
    buildFunctionEnv({
      assigned,
      resolve: (v) => (typeof v === 'string' ? v : undefined),
      localEnvKeys,
      source,
    });

  it('holds the assigned values, whatever the local environment has', () => {
    expect(build({ A: 'deployed', E: '' }, { A: 'shell', LEAK: '1' })).toEqual({
      env: { A: 'deployed', E: '' },
      missing: [],
    });
  });

  it("takes a value that can't be known locally from the local environment", () => {
    const ref = { Ref: 'Queue' };
    expect(build({ A: ref, B: ref, C: ref }, { A: 'local', B: '' })).toEqual({
      env: { A: 'local' },
      missing: ['B', 'C'],
    });
  });

  it('leaves out what is unassigned, without calling it missing', () => {
    expect(build({ A: null, B: undefined }, { A: 'x', B: 'x' })).toEqual({
      env: {},
      missing: [],
    });
  });

  it('adds the local-only names that are set, below assigned values', () => {
    const source = { DB_URL: 'http://localhost', A: 'shell', EMPTY: '' };
    expect(
      build({ A: 'deployed' }, source, ['DB_URL', 'A', 'EMPTY', 'UNSET']),
    ).toEqual({
      env: { A: 'deployed', DB_URL: 'http://localhost' },
      missing: [],
    });
  });
});

describe('describeMissing', () => {
  it('says nothing when nothing is missing', () => {
    expect(describeMissing({ a: [], b: [] })).toBeUndefined();
  });

  it('names each variable once, with its functions', () => {
    const lines = describeMissing({ a: ['ALL', 'ONE'], b: ['ALL'] })?.split(
      '\n',
    );
    expect(lines?.[0]).toMatch(/dotenv file/);
    expect(lines?.slice(1)).toEqual(['  ALL (every function)', '  ONE (a)']);
  });
});
