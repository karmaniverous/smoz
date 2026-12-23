/* REQUIREMENTS ADDRESSED (TEST)
- #58: under the inline server, each function runs with only the variables a
  deploy assigns to it (plus localEnvKeys, AWS access and system names), and
  can't change another function's.
- A function that fails to load, crashes or exits fails its own requests, and
  works again on the next one once its cause is gone.
*/
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LOCAL_ENV_KEYS_VAR } from '@/src/serverless/functionEnv';

import { type InlineServer, startServer } from './startServer.testutil';

/** Handler modules, by function name; each has a route `/<name>`. */
const functions = {
  a: `
    export const handler = async () => {
      const body = JSON.stringify(process.env);
      process.env.CHANGED = 'by a';
      return { statusCode: 200, body };
    };`,
  b: `
    const atLoad = { ...process.env };
    export const handler = async () =>
      ({ statusCode: 200, body: JSON.stringify({ ...atLoad, ...process.env }) });`,
  noexport: `export const other = 1;`,
  throws: `
    export const handler = async () => { throw new Error('thrown'); };`,
  // Dies on its first request; the marker file outlives the worker.
  crash: `
    import { existsSync, writeFileSync } from 'node:fs';
    export const handler = async () => {
      if (existsSync('crashed')) return { statusCode: 200, body: 'back' };
      writeFileSync('crashed', '');
      setTimeout(() => { throw new Error('uncaught'); });
      return new Promise(() => undefined);
    };`,
  throwsNull: `
    export const handler = () => {
      setTimeout(() => { throw null; });
      return new Promise(() => undefined);
    };`,
  exit: `
    export const handler = async () => process.exit(3);`,
};

describe('functions under the inline server', () => {
  let root: string;
  let server: InlineServer;
  const write = (file: string, code: string) => {
    const p = path.join(root, file);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, code);
  };

  beforeAll(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'smoz-worker-'));
    symlinkSync(
      path.resolve('node_modules'),
      path.join(root, 'node_modules'),
      'junction',
    );
    write('package.json', '{ "type": "module" }');
    // The server runs from source here, whose imports use this alias. tsx has to
    // find it in the worker too, through TSX_TSCONFIG_PATH.
    write(
      'tsconfig.dev.json',
      JSON.stringify({
        compilerOptions: { paths: { '@/src/*': [path.resolve('src/*')] } },
      }),
    );
    write('app/generated/register.functions.ts', 'export {};');
    const defs = Object.keys({ ...functions, late: '' }).map((name) => [
      name,
      {
        handler: `fns/${name}.handler`,
        events: [{ http: { method: 'get', path: `/${name}` } }],
        environment:
          name === 'a'
            ? { OWN: '${param:OWN}', NODE_OPTIONS: '--require /opt/none.cjs' }
            : {},
      },
    ]);
    write(
      'app/config/app.config.ts',
      `export const app = {
        environment: { NAME: '\${param:NAME}' },
        stages: {
          default: { params: { NAME: 'svc' } },
          dev: { params: { OWN: 'own' } },
        },
        buildAllServerlessFunctions: () => (${JSON.stringify(Object.fromEntries(defs))}),
      };`,
    );
    for (const [name, code] of Object.entries(functions))
      write(`fns/${name}.ts`, code);
    server = await startServer(root, {
      [LOCAL_ENV_KEYS_VAR]: '["DB_URL"]',
      DB_URL: 'http://localhost:8000',
      NAME: 'from the shell',
      LEAK: '1',
      TSX_TSCONFIG_PATH: path.join(root, 'tsconfig.dev.json'),
    });
  }, 25000);
  afterAll(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10 });
  });

  const get = async (name: string) => {
    const res = await fetch(`${server.url}/${name}`);
    return { status: res.status, body: await res.text() };
  };
  /** A function's variables, without the ones it needs to run at all. */
  const env = async (name: string) => {
    const all = JSON.parse((await get(name)).body) as Record<string, string>;
    const base =
      /^(AWS_.*|PATH|HOME.*|TMPDIR|TE?MP|LANG|LC_ALL|USERPROFILE|(LOCAL)?APPDATA|System(Root|Drive)|windir|ComSpec|PATHEXT)$/;
    return Object.fromEntries(
      Object.entries(all).filter(([key]) => !base.test(key)),
    );
  };

  it("gives a function its own variables, and not another's (#58)", async () => {
    const shared = { NAME: 'svc', DB_URL: 'http://localhost:8000' };
    // NODE_OPTIONS names a file of a Lambda layer: set, but not acted on.
    expect(await env('a')).toEqual({
      ...shared,
      OWN: 'own',
      NODE_OPTIONS: '--require /opt/none.cjs',
    });
    expect(await env('b')).toEqual(shared);
  }, 20000);

  it('reports a thrown error and a missing export', async () => {
    expect(await get('throws')).toMatchObject({
      status: 500,
      body: expect.stringContaining('thrown') as string,
    });
    expect(await get('noexport')).toMatchObject({
      status: 500,
      body: expect.stringContaining('no function export') as string,
    });
  }, 20000);

  it('loads a function again after it failed to load', async () => {
    expect((await get('late')).status).toBe(500);
    write('fns/late.ts', functions.b);
    expect((await get('late')).status).toBe(200);
  }, 20000);

  it('starts a function again after it crashed or exited', async () => {
    expect(await get('crash')).toMatchObject({
      status: 500,
      body: expect.stringContaining('uncaught') as string,
    });
    expect(await get('crash')).toEqual({ status: 200, body: 'back' });
    expect(await get('throwsNull')).toMatchObject({
      status: 500,
      body: expect.stringContaining('null') as string,
    });
    expect(await get('exit')).toMatchObject({
      status: 500,
      body: expect.stringContaining('code 3') as string,
    });
    expect((await get('b')).status).toBe(200);
  }, 20000);
});
