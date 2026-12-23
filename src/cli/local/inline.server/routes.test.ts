/* REQUIREMENTS ADDRESSED (TEST)
- The inline dev server serves container image functions from the
  image.command SMOZ defaults to the derived handler (#19), and skips image
  functions whose handler it can't find with a clear notice.
*/
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildRoutes, type CreateHandler } from './routes';

describe('inline.server/routes.buildRoutes', () => {
  let root = '';
  const handlerRef = 'fns/hello/handler.handler';
  const events = (p: string) => [{ http: { method: 'get', path: p } }];

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'smoz-routes-'));
    mkdirSync(path.join(root, 'fns', 'hello'), { recursive: true });
    writeFileSync(
      path.join(root, 'fns', 'hello', 'handler.ts'),
      'export const handler = async () => ({ statusCode: 200, body: "hi" });\n',
      'utf8',
    );
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const load = (fns: Record<string, unknown>) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const createHandler = vi.fn<CreateHandler>(
        ({ name }) =>
          () =>
            Promise.resolve({ statusCode: 200, body: name }),
      );
      const routes = buildRoutes(
        root,
        { buildAllServerlessFunctions: () => fns },
        createHandler,
      );
      const created = createHandler.mock.calls.map(([fn]) => fn);
      return {
        routes,
        created,
        warnings: warn.mock.calls.map((c) => String(c[0])),
      };
    } finally {
      warn.mockRestore();
    }
  };

  it('serves handler functions and image functions via image.command', async () => {
    const { routes, created, warnings } = load({
      plain: { handler: handlerRef, events: events('/plain') },
      boxed: {
        image: { uri: 'repo:tag', command: [handlerRef] },
        events: events('/boxed'),
      },
    });
    expect(
      routes.map((r) => `${r.method} ${r.pattern} ${r.handlerRef}`),
    ).toEqual([`GET /plain ${handlerRef}`, `GET /boxed ${handlerRef}`]);
    const moduleUrl = pathToFileURL(
      path.join(root, 'fns', 'hello', 'handler.ts'),
    ).href;
    expect(created).toEqual([
      { name: 'plain', moduleUrl, exportName: 'handler' },
      { name: 'boxed', moduleUrl, exportName: 'handler' },
    ]);
    expect(await routes[1]?.handler({} as never)).toEqual({
      statusCode: 200,
      body: 'boxed',
    });
    expect(warnings).toEqual([]);
  });

  it('skips a string image with a notice', () => {
    const { routes, warnings } = load({
      boxed: { image: 'repo@sha256:abc', events: events('/boxed') },
    });
    expect(routes).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /Skipping "boxed".*doesn't name a handler module/,
    );
  });

  it('skips an image whose command is not a project module, with a notice', () => {
    const { routes, warnings } = load({
      boxed: {
        image: { name: 'img', command: ['dist/main.handler'] },
        events: events('/boxed'),
      },
    });
    expect(routes).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /Skipping "boxed": image\.command "dist\/main\.handler" is not a handler module/,
    );
  });

  it('shares one handler between the routes of a function', () => {
    const { routes, created } = load({
      noDot: {
        handler: 'fns/hello/handler',
        events: [{ sqs: { arn: 'arn:q' } }, ...events('/a'), ...events('/b')],
      },
    });
    expect(
      routes.map((r) => `${r.method} ${r.pattern} ${r.handlerRef}`),
    ).toEqual([
      'GET /a fns/hello/handler.handler',
      'GET /b fns/hello/handler.handler',
    ]);
    expect(created).toHaveLength(1);
    expect(routes[0]?.handler).toBe(routes[1]?.handler);
  });

  it('silently skips non-image functions without a handler or events', () => {
    const { routes, warnings } = load({
      noHandler: { events: events('/x') },
      noEvents: { handler: handlerRef },
    });
    expect(routes).toEqual([]);
    expect(warnings).toEqual([]);
  });
});
