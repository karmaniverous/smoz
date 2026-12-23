---
title: Per‑function env (fnEnvKeys)
sidebar_label: Per‑function env
---

# Per‑function env (fnEnvKeys)

Expose only what each function needs. Provider‑level env is built from app‑wide exposed keys; add per‑function extras with `fnEnvKeys`.

```ts
// app/functions/rest/admin/things/get/lambda.ts
export const fn = app.defineFunction({
  httpContexts: ['private'],
  fnEnvKeys: ['PROFILE', 'DOMAIN_NAME'], // example; no `as const` needed
  callerModuleUrl: import.meta.url,
});
```

Keys every function needs go in `App.create({ functionDefaults: { fnEnvKeys: [...] } })`; they merge with each function's `fnEnvKeys`.

The handler's `options.env` is typed as exactly the keys the function receives: the app's global and stage `envKeys`, `functionDefaults.fnEnvKeys` and its own `fnEnvKeys`, each typed from its params schema. A key that isn't a params key is a type error.

At build time:

- Provider `environment` contains globally exposed keys from the app config.
- Per‑function `environment` contains only the additional keys you list here, excluding anything already globally exposed.

`smoz dev` gives each function the same variables, with the selected stage's values, and no others of yours. See [Function environment](../cli.md#function-environment), also for variables that only exist locally.

## Local or deployed?

`options.runtime` tells a handler where it runs: `'lambda'` when deployed, else `'local'` (`smoz dev` and unit tests). Use it for a value that only makes sense in Lambda:

```ts
export const handler = fn.handler(async (event, context, { env, runtime }) => {
  const fontDir = runtime === 'lambda' ? env.FONT_DIR : './assets/fonts';
  // ...
});
```

Code outside a handler, such as a logger module, calls `getRuntime()` for the same value:

```ts
import { getRuntime } from '@karmaniverous/smoz';

export const pretty = getRuntime() === 'local';
```

Don't use it to choose a param or variable in `app.config.ts` or `serverless.ts`: a deploy reads those on the deploying machine, where it is `'local'`.
