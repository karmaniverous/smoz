---
title: Troubleshooting
sidebar_label: Troubleshooting
---

# Troubleshooting

## Registers (module not found)

Symptoms:

- `Cannot find module '@/app/generated/register.*'`

Fix:

```bash
npx --no smoz register
```

Tip: Commit the generated `register.*.ts` to keep typecheck stable. The Serverless plugin (exported as `@karmaniverous/smoz/serverless-plugin`) runs `smoz register` before package/deploy. New apps have it in `serverless.ts`.

## Windows TypeScript path issues

- Normalize separators when deriving paths:

```ts
import { fileURLToPath } from 'node:url';
import { toPosixPath } from '@karmaniverous/smoz';
export const APP_ROOT_ABS = toPosixPath(
  fileURLToPath(new URL('..', import.meta.url)),
);
```

## A variable is missing in `smoz dev`

A function only gets the variables a deploy assigns to it.

- If the function needs it when deployed too, add the key to the app's `envKeys` or the function's `fnEnvKeys`.
- If it only exists locally, such as the URL of a local database, list it in `plugins.smoz.localEnvKeys`.
- If `dev` names it under `Not set, because the value isn't known locally`, set it in a dotenv file.

See [Function environment](../cli.md#function-environment).

## `Could not load credentials from any providers` in `smoz dev`

Run `npx --no smoz dev --verbose` and read the `[dev] aws:` line. Usually the profile isn't set (`AWS_LOCAL_PROFILE` in your dotenv files) or its SSO session expired (`aws sso login --profile <name>`). See [AWS session](../cli.md#aws-session).

## `cannot derive eventType` at cold start

Symptoms:

- A deployed function fails at cold start with `defineFunction: cannot derive eventType for /var/task/...`, while `smoz dev` works.

Fix:

- Upgrade SMOZ: 0.4.0 measured the path against `appRootAbs`, which points inside the bundle once esbuild inlines `app.config.ts`. Later versions derive from the function file's own location; see [Bundled or not, the same result](../overview.md#bundled-or-not-the-same-result).
- If it persists, check that the file is under `functions/<eventType>/` with `<eventType>` a key of `eventTypeMapSchema`, or pass `eventType` explicitly.
- If the path in the error is another function's folder, that function imports this one's `lambda.ts` or `handler.ts`; see the next section.

## `cannot apply functionDefaults.functionName` (or `cannot derive eventType`) in a deployed function only

Symptoms:

- A deployed function fails at cold start with `defineFunction: cannot apply functionDefaults.functionName for /var/task/app/functions/<other function>: it is not under ...`, or registers under the wrong name, while unit tests pass.

Cause and fix:

- Another function imports this function's `lambda.ts` (directly or through its `handler.ts`). Bundled there, it sees the importer's `import.meta.url`. Move the shared code to a module outside `app/functions`. The ESLint rule `smoz/no-cross-function-imports` catches this; see [Project structure rules](./project-structure.md).

## `Top-level await is currently not supported with the "cjs" output format`

- Serverless compiles `serverless.ts` to CommonJS, loading every `lambda.ts` and its imports. Move the `await` into the handler (or an initialisation function it calls). `npm run print` (which `npm run verify` runs) and `npm run package` catch this before deploy; see [Project structure rules](./project-structure.md).

## serverless‑offline loops or stale artifacts

- Ensure registers are fresh (`npx --no smoz register`).
- Clear caches/build output if necessary:

```bash
rimraf .tsbuild .rollup.cache dist
```

## Validation 400s and 500s

- The HTTP stack answers an event that fails `eventSchema` with `400 Invalid event`: check the request against the schema.
- It answers a handler result that fails `responseSchema` with `500 Invalid response`: the handler returned something the schema rejects. The Zod issues are in the function's logs.
- Non-HTTP functions (SQS, Step Functions, Cognito, ...) validate too: an invalid event throws `Invalid event` before the handler, an invalid response throws `Invalid response` after it. The error carries the Zod `issues`. See [Validation and the handler event](./validation.md).

## HEAD routes

- Do not duplicate HEAD; the HTTP stack short‑circuits HEAD to `200 {}` and sets the configured content type.
