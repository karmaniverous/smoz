---
title: Overview
sidebar_label: Overview
sidebar_position: 1
---

# SMOZ overview

SMOZ is a tiny, pragmatic toolkit:

- Author Lambda handlers with Middy and first‑class Zod validation
- Define your app once and generate:
  - Serverless functions (handler strings, HTTP events, env mapping)
  - OpenAPI 3.1 paths (hand‑crafted, no magic)
- Keep prod code small and testable (no framework lock‑in)

Why this stack?

- Serverless makes deployment boring
- Middy is the right level of middleware
- OpenAPI is your contract (hand‑crafted here—no leaky auto‑gen)
- Zod is a fast, composable runtime validator that doubles as types

## Core ideas

- Schema‑first App
  - Define global/stage params and env keys
  - Register functions once, then aggregate Serverless + OpenAPI
- HTTP runtime wrapper
  - Event/body normalization, content negotiation
  - Zod validation before/after the handler
  - Error exposure: invalid event → 400, invalid response → 500
  - CORS, JSON, HEAD short‑circuit
- Non‑HTTP stays lean
  - Bypass Middy entirely; same options surface

## Quick mental model

1. You register endpoints with `app.defineFunction({ ... })` in small per‑endpoint modules (lambda.ts, handler.ts, optional openapi.ts).
2. A tiny CLI keeps “register” files up to date:
   ```
   npx --no smoz register
   ```
3. Serverless and OpenAPI aggregate from the registry:
   ```ts
   // serverless.ts
   import '@/app/generated/register.functions';
   import '@/app/generated/register.serverless';
   export default { functions: app.buildAllServerlessFunctions() };
   ```
   ```ts
   // app/config/openapi.ts
   import '@/app/generated/register.openapi';
   const paths = app.buildAllOpenApiPaths();
   ```

## What `defineFunction` derives from the path

A function's folder under `app/functions` already says most of what SMOZ needs. Only `callerModuleUrl` is required; for `app/functions/rest/users/get/lambda.ts`:

| Field              | Derived value                 | Rule                                                                               |
| ------------------ | ----------------------------- | ---------------------------------------------------------------------------------- |
| `eventType`        | `'rest'`                      | First folder under `<appRootAbs>/functions`; must be a key of `eventTypeMapSchema` |
| `endpointsRootAbs` | `<appRootAbs>/functions/rest` | `<appRootAbs>/functions/<eventType>`                                               |
| `method`           | `'get'`                       | Last folder (HTTP only)                                                            |
| `basePath`         | `'users'`                     | Folders between `endpointsRootAbs` and the method folder (HTTP only)               |
| `functionName`     | `functions_rest_users_get`    | Folder relative to `appRootAbs`, joined with `_`                                   |
| `httpContexts`     | `['public']`                  | Built-in default                                                                   |
| `contentType`      | `'application/json'`          | Built-in default                                                                   |

```ts
// app/functions/rest/users/get/lambda.ts
import { z } from 'zod';

import { app } from '@/app/config/app.config';

export const responseSchema = z.array(z.object({ id: z.string() }));

export const fn = app.defineFunction({
  eventType: 'rest', // derivable, but only a literal types the event; see below
  responseSchema,
  callerModuleUrl: import.meta.url,
});
```

An explicit field always wins over a derived one, so set `basePath` or `functionName` where a function departs from its folder. If `eventType` is omitted and the file isn't under `functions/<eventType>/`, or that folder isn't a key of `eventTypeMapSchema`, `defineFunction` throws when the module loads, naming the fix. It also throws when the derived `eventType` is HTTP and the method or base path can't be derived (e.g. `functions/rest/lambda.ts`, or `functions/rest/users/lambda.ts` where `users` isn't a method): put the file in `functions/rest/<path>/<method>/` or pass `method` and `basePath`. With an explicit `eventType` there is no such check, and a function without a derivable route gets no HTTP event and no OpenAPI path.

`eventType` is worth passing even though it can be derived: given explicitly, the literal token types the handler's event (e.g. `APIGatewayProxyEvent` for `'rest'`). Omitted, the handler's event type widens to the union of all event types in the map. `smoz init` and `smoz add` write it into every function they scaffold. How `eventSchema` then shapes the event is in [Validation and the handler event](./recipes/validation.md).

### Bundled or not, the same result

Derivation keys off the function file's own location (`.../functions/<eventType>/...`), so it gives the same result when the function runs unbundled (`smoz dev`, `serverless.ts`, `smoz openapi`) and when it runs from a deployed Lambda bundle.

That matters because `defineFunction` runs again at cold start, inside the bundle. The Serverless esbuild build inlines `app.config.ts` into each function's bundle, so the template's `APP_ROOT_ABS` (`new URL('..', import.meta.url)`) resolves next to the bundle instead of to `app/`: for `/var/task/app/functions/rest/users/get/handler.mjs` it is `/var/task/app/functions/rest/users`. When the caller isn't under `<appRootAbs>/functions/` and `appRootAbs` itself lies inside a `functions` folder, SMOZ measures from the folder holding the caller's last `functions/<eventType>/` (where `<eventType>` is a key of `eventTypeMapSchema`) instead. `eventType`, `endpointsRootAbs`, `method`, `basePath`, the name style's `segments` and the built-in `functionName` then match what `serverless.ts` derived at build time.

Values you compute from `APP_ROOT_ABS` yourself, such as an explicit `endpointsRootAbs`, are not corrected inside the bundle: an explicit value always wins. Prefer the derived value; if you need an explicit one at cold start, don't build it from `APP_ROOT_ABS`.

### App-wide defaults (`functionDefaults`)

Where your functions share a value that differs from the built-in default, set it once in `App.create`:

```ts
export const app = App.create({
  // ...
  functionDefaults: {
    httpContexts: ['my', 'private'],
    fnEnvKeys: ['TABLE_NAME'],
    // 'kebab': functions/rest/user/logo/patch -> 'user-logo-patch'
    functionName: 'kebab',
  },
});
```

Precedence for every field: the function's own value, then `functionDefaults`, then the built-in default. In detail:

- `fnEnvKeys` merge with the function's keys (no duplicates).
- `serverless` (Lambda properties such as `memorySize`, `timeout`, `tenancy` or `image`) merges key by key under the function's own `serverless`, and `image` one level deeper when both are objects; see [Per-function Lambda config](./recipes/lambda-config.md).
- `http` is a layer of the [middleware stack](./middleware.md) between the app's `http.defaults` and the profile, and it never overrides what the function chose. Options resolve, lowest to highest: `http.defaults`, `functionDefaults.http.options`, the selected profile, the function's own `http.options`. `functionDefaults.http.profile` is used only when the function selects no profile; its `extend`, `transform` and `replace` only when the function sets no value for that key. A profile name (the function's or the default's) that isn't in `http.profiles` throws when the function is defined.
- `contentType` is the type of the response, not of the request body. This default is the lowest layer of the content type: the app's `http.defaults`, `functionDefaults.http.options` and the selected profile all beat it. A function's own `contentType` beats every one of those; only its own `http.options.contentType` beats it (see [Middleware](./middleware.md)).
- `functionName` is a name style, used only when a function sets no `functionName`: `'kebab'`, or a function `(ctx) => string` receiving `eventType`, `segments` (folders under `endpointsRootAbs`, e.g. `['user', 'logo', 'patch']`) and `defaultName` (the built-in name). Changing a style renames deployed functions.
- `httpContexts`, `contentType` and `http` only affect HTTP functions.

## Path hygiene (cross‑platform)

Windows uses backslashes, which can leak into string comparisons and generated artifacts. Normalize consistently:

```ts
import { toPosixPath } from '@karmaniverous/smoz';
```

## Where next

- Getting started
- CLI
- Middleware
- Templates
