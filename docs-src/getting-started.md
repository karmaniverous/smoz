---
title: Getting started
sidebar_label: Getting started
sidebar_position: 2
---

# Getting started

## Quick start (from zero)

```bash
npx -p @karmaniverous/get-dotenv@^8.4.0 -p @karmaniverous/smoz smoz init
npx --no smoz dev -p 3000
```

- The first command scaffolds a new app and installs its dependencies, including a local `smoz` bin and `@karmaniverous/get-dotenv`, which the bin needs.
- The second command starts the inline local backend and keeps registers + OpenAPI fresh.
- Browse http://localhost:3000/openapi

Offline option (serverless‑offline):

```bash
npx --no smoz dev -l offline -p 3000
```

Add your first endpoint:

```bash
npx --no smoz add rest/foo/get
```

## Install

```bash
npm i @karmaniverous/smoz zod zod-openapi
npm i -D @karmaniverous/get-dotenv@^8.4.0
```

@karmaniverous/get-dotenv (^8.4.0) is an optional peer dependency: the smoz CLI needs it, your Lambda code doesn’t. Without it, smoz prints how to install it and exits 1.

`zod-openapi` (^6) and `@serverless/typescript` (^4.30) are optional peer dependencies: SMOZ's type declarations import their types. Install `@serverless/typescript` as a dev dependency when you type `serverless.ts` or a function's `serverless` config (the template does).

Dev tooling (recommended):

```bash
npm i -D typescript typescript-eslint eslint prettier typedoc
```

## Initialize a new app

```bash
npx --no smoz init --yes
```

This scaffolds:

- app/config/app.config.ts — schemas/config (params, env, http tokens)
- app/functions/\*\* — endpoints (rest/http and non‑HTTP)
- app/generated/\*\* — registers and OpenAPI JSON placeholder
- serverless.ts — uses the app registry to build functions
- scripts, lint/typecheck/docs configs

Optional defaults (smoz.config.json):

- `cliDefaults.init` — set `template`, `onConflict`, and `install`
- `cliDefaults.dev.local` — set default local mode (`inline`|`offline`)

## Generate registers and OpenAPI

```bash
npx --no smoz register
npm run openapi
```

`openapi` will:

1. Import `app/generated/register.openapi.ts`
2. Call `app.buildAllOpenApiPaths()`
3. Write `app/generated/openapi.json`

## Live dev loop (optional)

Use the dev loop to keep registers/OpenAPI fresh and (optionally) serve HTTP:

```bash
npx --no smoz dev
```

See the CLI page for flags and inline/offline details. Inline is the default backend for --local; use `--local offline` to run serverless-offline instead.

## Package or deploy with Serverless

```bash
npm run package   # no deploy
# or
npm run deploy
```

Serverless picks up:

- `functions` from `app.buildAllServerlessFunctions()`
- Provider‑level env from `app.environment`
- Stages/params from `app.stages`

## Author an endpoint (HTTP)

```ts
// app/functions/rest/hello/get/lambda.ts
import { z } from 'zod';
import { app } from '@/app/config/app.config';

export const responseSchema = z.object({ ok: z.boolean() });

export const fn = app.defineFunction({
  eventType: 'rest', // types the handler's event; smoz add writes it for you
  responseSchema,
  callerModuleUrl: import.meta.url,
});
```

The method (`get`), base path (`hello`), function name, security context (`public`) and content type (`application/json`) all derive from the folder and built-in defaults; set any of them explicitly to override. See "What `defineFunction` derives from the path" in the [Overview](./overview.md).

```ts
// app/functions/rest/hello/get/handler.ts
import { fn } from './lambda';
// The return value is checked against responseSchema; no casts needed.
export const handler = fn.handler(async () => ({ ok: true }));
```

The handler receives the event as validated by `eventSchema` (parsed values on the keys it declares) and returns what `responseSchema` validates. See [Validation and the handler event](./recipes/validation.md).

```ts
// app/functions/rest/hello/get/openapi.ts
import { fn, responseSchema } from './lambda';
fn.openapi({
  summary: 'Hello',
  description: 'Return a simple OK payload.',
  responses: {
    200: {
      description: 'Ok',
      content: { 'application/json': { schema: responseSchema } },
    },
  },
  tags: ['public'],
});
```

Re‑generate:

```bash
npx --no smoz register
npm run openapi
```

## Contributing and local DX

- Run once locally: `npm run build` in the smoz repo so editors resolve `@karmaniverous/smoz` types across templates.
- Lint & format: ESLint drives Prettier (`prettier/prettier`: error). Use:
  ```bash
  npm run lint:fix
  npm run templates:lint:fix
  ```
- Typecheck:
  ```bash
  npm run typecheck
  npm run templates:typecheck
  ```
