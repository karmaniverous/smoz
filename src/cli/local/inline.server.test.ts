import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  type InlineServer,
  startServer,
} from './inline.server/startServer.testutil';

describe('inline server (integration)', () => {
  let server: InlineServer;

  beforeAll(async () => {
    server = await startServer(process.cwd());
  }, 25000);
  afterAll(async () => {
    await server.close();
  });

  it('GET /openapi returns 200 JSON with openapi 3.1.0', async () => {
    const res = await fetch(`${server.url}/openapi`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(200);
    const ct = res.headers.get('content-type') ?? '';
    expect(ct.toLowerCase()).toContain('application/json');
    const body = (await res.json()) as { openapi?: string };
    expect(body.openapi).toBe('3.1.0');
  });

  it('HEAD /openapi returns 200 with Content-Type', async () => {
    const res = await fetch(`${server.url}/openapi`, {
      method: 'HEAD',
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(200);
    const ct = res.headers.get('content-type') ?? '';
    expect(ct.toLowerCase()).toContain('application/json');
  });

  it('GET /no-such returns 404 Not Found', async () => {
    const res = await fetch(`${server.url}/no-such`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    expect(res.status).toBe(404);
    const ct = res.headers.get('content-type') ?? '';
    expect(ct.toLowerCase()).toContain('application/json');
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe('Not Found');
  });

  it("applies the app's serverless.ts binaryMediaTypes", async () => {
    await vi.waitFor(() => {
      expect(server.stdout()).toMatch(
        /\[inline\] binaryMediaTypes: multipart\/form-data from serverless\.ts/,
      );
    });
  });
});
