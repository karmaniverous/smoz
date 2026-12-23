/* REQUIREMENTS ADDRESSED (TEST)
- A form type resolved as the response contentType warns at definition (#52).
*/
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FunctionHttpConfig } from '@/src/http/middleware/httpStackCustomization';
import { at, call, makeApp } from '@/src/test/defineFunctionApp';

const multipart = 'multipart/form-data';
const callerModuleUrl = at('functions/rest/logo/patch');
const warnings = () =>
  vi.mocked(console.warn).mock.calls.map(([message]) => String(message));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a form type set as contentType', () => {
  it('warns at definition, naming the function, the 406 and the parser option', () => {
    makeApp().defineFunction({ contentType: multipart, callerModuleUrl });
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain("'functions_rest_logo_patch'");
    expect(warnings()[0]).toContain('406');
    expect(warnings()[0]).toContain('functionDefaults');
    expect(warnings()[0]).toContain('http.options.multipartBodyParser');
  });

  it('keeps its meaning: it is still the response type', async () => {
    const handler = makeApp()
      .defineFunction({ contentType: multipart, callerModuleUrl })
      .handler(async () => 'ok');
    const json = await call(handler, { method: 'PATCH' });
    expect(json.statusCode).toBe(406);
    const any = await call(handler, {
      method: 'PATCH',
      headers: { Accept: '*/*' },
    });
    expect(any.statusCode).toBe(200);
    expect(any.headers['Content-Type']).toBe(multipart);
  });

  it.each([
    'Multipart/Form-Data',
    'multipart/form-data; boundary=x',
    'application/x-www-form-urlencoded',
  ])('warns for %s', (contentType) => {
    makeApp().defineFunction({ contentType, callerModuleUrl });
    expect(warnings()).toHaveLength(1);
  });

  it.each([
    ['functionDefaults', { functionDefaults: { contentType: multipart } }],
    ['http.defaults', { http: { defaults: { contentType: multipart } } }],
    [
      'the default profile',
      {
        http: { profiles: { up: { contentType: multipart } } },
        functionDefaults: { http: { profile: 'up' } },
      },
    ],
  ])('warns when %s sets it, unless the function overrides it', (_, extra) => {
    makeApp(extra).defineFunction({ callerModuleUrl });
    expect(warnings()).toHaveLength(1);
    makeApp(extra).defineFunction({
      contentType: 'application/json',
      callerModuleUrl,
    });
    expect(warnings()).toHaveLength(1);
  });

  it.each([
    [
      'an upload function without a contentType',
      { http: { options: { multipartBodyParser: {} } } },
    ],
    ['another response type', { contentType: 'text/csv' }],
    [
      'a replaced stack, which ignores contentType',
      { contentType: multipart, http: { replace: { stack: {} } } },
    ],
  ])('stays quiet for %s', (_, options) => {
    makeApp().defineFunction({ ...options, callerModuleUrl });
    expect(warnings()).toEqual([]);
  });

  it('stays quiet for a replaced stack from functionDefaults', () => {
    makeApp({
      functionDefaults: { http: { replace: { stack: {} } } },
    }).defineFunction({ contentType: multipart, callerModuleUrl });
    expect(warnings()).toEqual([]);
  });

  it("warns when the function's own http.replace unsets the default's", () => {
    // An app without exactOptionalPropertyTypes can pass an explicit undefined.
    const http = { replace: undefined } as unknown as FunctionHttpConfig;
    makeApp({
      functionDefaults: { http: { replace: { stack: {} } } },
    }).defineFunction({ contentType: multipart, http, callerModuleUrl });
    expect(warnings()).toHaveLength(1);
  });

  it('stays quiet for a non-HTTP function', () => {
    makeApp({ functionDefaults: { contentType: multipart } }).defineFunction({
      callerModuleUrl: at('functions/sqs/tick'),
    });
    expect(warnings()).toEqual([]);
  });
});
