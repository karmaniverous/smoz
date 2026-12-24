---
title: CLI
sidebar_label: CLI
sidebar_position: 5
---

# CLI

## From zero in two commands

```bash
npx -p @karmaniverous/get-dotenv@^8.4.0 -p @karmaniverous/smoz smoz init
npx --no smoz dev -p 3000
```

- The first command scaffolds a new app and installs dependencies (including a local `smoz` bin).
- The second command starts the inline local backend; open http://localhost:3000/openapi
- Prefer serverless‑offline? Use `-l offline`: `npx --no smoz dev -l offline -p 3000`

This mirrors the README quickstart for the fastest path to “it runs.”

## Signature

```bash
npx --no -- smoz -h
```

Prints smoz's version and description, the root options and the commands. `smoz <command> -h` prints a command's help.

Print the CLI version:

```bash
npx --no -- smoz -V
```

`-v` is not the version: it is get-dotenv's `-v, --vars` root option (extra variables, `KEY1=VAL1 KEY2=VAL2`).

## init

```bash
npx --no smoz init --yes
```

`npx --no smoz` runs the `smoz` bin installed in your project (with `@karmaniverous/get-dotenv` ^8.4.0, which the CLI needs). `--no` stops npx from downloading a package when the bin isn't installed: the name `smoz` on npm doesn't belong to this package, which is `@karmaniverous/smoz`. When an option comes straight after `smoz`, write `npx --no -- smoz -h`, or npx may take the option as its own. First‑time npx note: in an empty directory, run `npx -p @karmaniverous/get-dotenv@^8.4.0 -p @karmaniverous/smoz smoz init` instead — it uses the published packages and installs the template's dependencies (get-dotenv included), so subsequent `npx --no smoz …` commands run from your local bin.

Scaffolds a new app:

- Shared “project” boilerplate
- Selected template (default: default); `.git` and `node_modules` directories are excluded at every depth
- Seeds empty register placeholders in `app/generated/`

Options:

- `-t, --template <name>` — template name (default: `default`) or a filesystem directory
- `-y, --yes` — no prompts; conflicts write `*.example` files
- `--conflict <policy>` — `overwrite`, `example`, `skip` or `ask`
- `--install <pm>` — install dependencies with npm, pnpm, yarn or bun
- `--no-install` — don't install dependencies

Dependencies are installed by default, with the package manager detected from the directory.

## register

```bash
npx --no smoz register
```

Scans `app/functions/**` for:

- `lambda.ts` → register.functions.ts
- `openapi.ts` → register.openapi.ts
- `serverless.ts` → register.serverless.ts (non‑HTTP)

One‑shot, idempotent, POSIX‑sorted, formatted with the project's own Prettier and config when it has Prettier installed (found like Prettier in [openapi](#openapi); smoz never uses its own copy). `smoz add` formats what it scaffolds the same way. For a live authoring loop that keeps registers (and OpenAPI) fresh, use `smoz dev` instead of a register watcher.

## add

```bash
npx --no smoz add rest/foo/get
npx --no smoz add step/activecampaign/contacts/getContact
npx --no smoz add rest/users/:id/get
```

Scaffold:

- HTTP: lambda.ts, handler.ts, openapi.ts
- non‑HTTP: lambda.ts, handler.ts

Paths must follow the convention under `app/functions/<eventType>/...`.

The generated `lambda.ts` sets the schemas, `callerModuleUrl` and a literal `eventType` (it derives from the folder too, but only a literal types the handler's event; see [Validation and the handler event](./recipes/validation.md)). The method, base path, function name, contexts and content type derive from the folder and the app's `functionDefaults` (see "What `defineFunction` derives from the path" in the [Overview](./overview.md)); add a field to override it.

Path parameters

- You can write params as `:id`, `{id}`, or `[id]`:
  - Accepted spec forms (equivalent): `rest/users/:id/get`, `rest/users/{id}/get`, `rest/users/[id]/get`.
  - On disk, folders are Windows‑safe: `app/functions/rest/users/[id]/get/*`.
  - In code, lambda.ts uses a native API path: `basePath: 'users/{id}'`. This is the one field `add` writes explicitly, because the folder path (`users/[id]`) isn't the API path.
  - The scaffolded `openapi.ts` includes a path parameters array and a short “Path template” hint (e.g., `/users/{id}`).

Consuming path parameters (eventSchema & handler)

- Validate only what you need; the HTTP stack normalizes v1 events so `pathParameters` is an object before validation.
- String id (e.g., UUID):

```ts
export const eventSchema = z.object({
  pathParameters: z.object({
    id: z.string().uuid(), // or z.string().min(1)
  }),
});

export const handler = fn.handler(async (event) => {
  const id = event.pathParameters.id; // string: the schema's parsed output
  return { ok: true };
});
```

- Numeric id (coerce to number; the handler receives a `number` at runtime, not just in its type). See [Validation and the handler event](./recipes/validation.md):

```ts
export const eventSchema = z.object({
  pathParameters: z.object({
    id: z.coerce.number().int().positive(),
  }),
});
```

Portability

- `:` is not allowed in Windows paths. The CLI uses `[id]` on disk and `{id}` in code/docs to remain portable while staying native to API Gateway/OpenAPI.

## openapi

```bash
npx --no smoz openapi
```

One-shot: runs `app/config/openapi.ts` with tsx to write `app/generated/openapi.json`, then formats that file with Prettier. tsx and Prettier must be installed for the project (as dev dependencies). They are found the way Node resolves packages: the nearest copy wins, searching the project's own `node_modules` first, then each parent directory's. So in an npm workspaces monorepo a service in `packages/service` uses the copies npm hoisted to the repo root, unless it installs its own. Prettier must be installed in the project or a parent directory: a global install (including one reached through `NODE_PATH`) isn't used.

## dev

```bash
npx --no smoz dev
```

Long‑running dev loop that watches source files and runs, in order. Inline is the default local backend; use `--local offline` to run serverless-offline.

1. `register` (if enabled)
2. `openapi` (if enabled)
3. local HTTP backend actions (restart/refresh if applicable)

Flags:

- `-r, --register` / `-R, --no-register` (default: on)
- `-o, --openapi` / `-O, --no-openapi` (default: on)
- `-l, --local [mode]` — `inline` (default) or `offline`
- `--aws` / `--no-aws` — require, or skip, the AWS session (default: get one when the CLI has an `aws` plugin; see [AWS session](#aws-session))
- `-s, --stage <name>` — stage name (default: `plugins.smoz.stage` in the get-dotenv config, then `STAGE`, then `dev`)
- `-p, --port <n>` — port (0=random)
- `-V, --verbose` — verbose logging

Root version flag:

- `-V, --version` — print the `smoz` version. On `dev` and `openapi`, `-V` is `--verbose`.

Notes:

- Inline backend maps Node HTTP → API Gateway v1 event → wrapped handler → response. It prints a route table and the selected port at startup. Request bodies whose Content-Type matches `provider.apiGateway.binaryMediaTypes` in `serverless.ts` arrive base64-encoded with `isBase64Encoded: true`, as API Gateway sends them; other bodies arrive as UTF-8 text. Response bodies a handler returns with `isBase64Encoded: true` are decoded to bytes. The list is read once at startup, and the startup output prints it: restart after changing it. Without a loadable `serverless.ts`, dev uses a fallback list (see [Multipart form data](./middleware.md#multipart-form-data-opt-in)).
- Offline backend runs `serverless offline` in a child process, using the project's installed `serverless` (found like Prettier in [openapi](#openapi), including a copy hoisted to a workspace root, and looked up again on each restart) or else the one on PATH; when the route surface changes (register writes), the child is restarted automatically.
- The loop watches `lambda.ts`, `openapi.ts` and `serverless.ts` under `app/functions`. Adding, changing or removing one re-runs the tasks. The inline backend then restarts if `register` wrote a file or `openapi.json` changed; the offline backend, only if `register` wrote. Other edits, such as to `handler.ts`, don't restart the inline backend: restart `dev` to load them.
- The loop prints “Updated” vs “No changes” per task run; bursts are debounced.
- The inline backend runs each function in a worker thread of its own, which starts on the function's first request, like a cold start. A module that fails to load, an uncaught error or `process.exit` fails that function's open requests with a 500, and its next request starts it again.

### Function environment

In dev, a function's `process.env` holds what a deploy assigns to it: the `environment` in `serverless.ts` (the app's `envKeys`), and its own (`fnEnvKeys`), with the values of the selected stage. A value there beats one in your shell or dotenv files. No other variable of yours reaches the function, and it can't see or change another function's.

What it gets besides:

- AWS credentials, profile, region and endpoint variables, which Lambda provides through the function's role.
- With the inline backend, a few system variables such as `PATH`, `HOME` and `TMPDIR`. serverless-offline instead sets the variables Lambda does, and passes on every `AWS_*` variable.
- The local variables you list in `plugins.smoz.localEnvKeys` in `getdotenv.config.json`, for values that only exist locally. Set the values in your shell or a dotenv file:

  ```json
  { "plugins": { "smoz": { "localEnvKeys": ["DB_URL"] } } }
  ```

A value that is only known once deployed, such as `{ Ref: 'MyQueue' }`, has none in dev. Set the variable in a dotenv file to give it one: that is used only where the deployed value isn't known. Otherwise the variable stays unset, and `dev` names it at startup. The inline backend resolves `${param:…}`, `${env:…}`, `${self:…}`, `${opt:stage}`, `${sls:stage}` and `${aws:region}`, with fallbacks; other Serverless variables, such as `${ssm:…}`, count as not known.

A `TZ` variable doesn't change a function's dates in dev, because Node has one time zone for the whole process. Lambda runs in UTC: start `dev` with `TZ=UTC` in your shell to match it.

Code that only makes sense in Lambda can check [where it runs](./recipes/per-function-env.md#local-or-deployed).

The offline backend needs smoz's Serverless plugin for this, which new apps have. In an older app, add it to `serverless.ts` (`dev` warns when it is missing):

```ts
plugins: ['serverless-offline', '@karmaniverous/smoz/serverless-plugin'],
```

- The plugin also runs `smoz register` before `package` and `deploy`.
- It turns off serverless-offline's `localEnvironment` and `useInProcess`, which would let your whole environment reach every function. Use `localEnvKeys` instead of the first.
- serverless-offline starts Node with a function's `NODE_OPTIONS`. If that names a file that only exists in Lambda, such as a layer's, the function fails to start. The inline backend sets `NODE_OPTIONS` and `NODE_PATH` only after the function has loaded, so Node doesn't act on them.

### AWS session

`smoz dev` gets the AWS session of the CLI it runs in, so handlers that call AWS and `${aws:…}` variables under serverless-offline work without an `aws -c` wrapper. It asks get-dotenv's `aws` plugin, which the `smoz` bin includes, and which a CLI of your own can mount beside `smozPlugin()`. The plugin finds the profile and region as it does for `smoz aws`: from its `plugins.aws` config or your dotenv files, for example:

```bash
# .env.local
AWS_LOCAL_PROFILE=my-profile
```

The session needs the AWS CLI v2 and is established once, when `dev` starts (not with `--local false`). Exported role and SSO keys expire: when AWS calls start to fail in a long run, restart `dev`. A backend restart that `dev` does itself also gets new keys.

`dev` still starts without AWS. By default (`auto`), it only adds what is missing:

- With `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` already set (CI, or inside `aws -c`), or `AWS_PROFILE` set (in your shell or dotenv files), it leaves those in charge and asks for nothing. `AWS_LOCAL_PROFILE` is different: AWS SDKs ignore it, so `dev` turns it into a session.
- An `AWS_REGION` already set stays. Otherwise the region comes from the `aws` plugin.
- Without an `aws` plugin, a profile or credentials, it leaves the environment as it was. `--verbose` says so.
- If an SSO login fails, it prints a warning and starts anyway. `aws sso login` only runs when `plugins.aws.loginOnDemand` is on, in an interactive terminal.

Set the default for a project with `plugins.smoz.aws` in `getdotenv.config.json`; `--aws` and `--no-aws` beat it:

```json
{ "plugins": { "smoz": { "aws": "never" } } }
```

- `auto` — the default, as above.
- `always` (`--aws`) — use the plugin's session and region, whatever is already set. `dev` fails if the CLI has no `aws` plugin or the login fails. Missing credentials only print a warning.
- `never` (`--no-aws`) — no AWS session.
