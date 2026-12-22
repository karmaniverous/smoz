/**
 * SMOZ command plugin (get-dotenv plugin-first host).
 *
 * Registers init/add/register/openapi/dev on a GetDotenvCli instance and
 * delegates to existing implementations. No business logic here.
 */
import {
  definePlugin,
  type GetDotenvCliPublic,
  type PluginWithInstanceHelpers,
} from '@karmaniverous/get-dotenv/cliHost';
import { packageDirectorySync } from 'package-directory';

import { runAdd } from '@/src/cli/add';
import { type AwsMode, createDevAwsSession } from '@/src/cli/dev/aws';
import {
  readProjectSmozConfig,
  type SmozPluginConfig,
  smozPluginConfigSchema,
} from '@/src/cli/dev/config';
import { runDev } from '@/src/cli/dev/index';
import { runInit } from '@/src/cli/init';
import { runOpenapi } from '@/src/cli/openapi';
import { runRegister } from '@/src/cli/register';

const repoRoot = (): string => packageDirectorySync() ?? process.cwd();

/**
 * Add smoz's commands to `cli`.
 *
 * @param cli - the command to add them to: a plugin mount or a host's root
 * @param readConfig - reads the `plugins.smoz` config when a command runs;
 *   by default from the project's `getdotenv.config.json`, for a host that
 *   doesn't mount the plugin
 */
export const setupSmozCommands = (
  cli: GetDotenvCliPublic,
  readConfig: () => SmozPluginConfig = () => readProjectSmozConfig(repoRoot()),
): void => {
  // init
  cli
    .command('init')
    .description('Scaffold a new SMOZ app from a template')
    .option('-t, --template <name>', 'template name', 'default')
    .option('-y, --yes', 'assume “example” on conflicts')
    .option('--no-install', 'do not install dependencies')
    .option('--install <pm>', 'explicit package manager (npm|pnpm|yarn|bun)')
    .option('--conflict <policy>', 'overwrite|example|skip|ask')
    .action(async (opts: Record<string, unknown>) => {
      // Bootstrap the directory the user selected. Looking up a package root
      // here can escape an empty cwd into an unrelated ancestor package.
      const root = process.cwd();
      const template =
        typeof opts.template === 'string' ? opts.template : 'default';

      const yes = Boolean(opts.yes);
      const noInstall = Boolean(opts['noInstall']);
      const pmRaw = (opts.install as string | undefined) ?? undefined;
      const conflict = (opts.conflict as string | undefined) ?? undefined;
      await runInit(root, template, {
        ...(yes ? { yes } : {}),
        ...(noInstall ? { noInstall } : {}),
        ...(pmRaw ? { install: pmRaw } : {}),
        ...(conflict ? { conflict } : {}),
      });
    });

  // add
  cli
    .command('add')
    .description('Scaffold a function under app/functions')
    .argument('<spec>', 'spec: <eventType>/<segments...>/<method>')
    .action(async (spec: string) => {
      const root = repoRoot();
      if (typeof spec !== 'string' || !spec.trim()) {
        throw new Error('smoz add: missing <spec> (e.g., rest/foo/get)');
      }
      await runAdd(root, spec);
    });

  // register
  cli
    .command('register')
    .description('Generate side-effect register files')
    .action(async () => {
      const root = repoRoot();
      await runRegister(root);
    });

  // openapi
  cli
    .command('openapi')
    .description('Generate OpenAPI document (app/generated/openapi.json)')
    .option('-V, --verbose', 'verbose output')
    .action(async (opts: { verbose?: boolean }) => {
      const root = repoRoot();
      await runOpenapi(root, { verbose: !!opts.verbose });
    });

  // dev
  cli
    .command('dev')
    .description('Dev loop: register/openapi + local backend (inline|offline)')
    .option('-r, --register', 'run register step (default on)')
    .option('-R, --no-register', 'disable register step')
    .option('-o, --openapi', 'run openapi step (default on)')
    .option('-O, --no-openapi', 'disable openapi step')
    .option(
      '-l, --local [mode]',
      'local mode: inline | offline | false (default inline)',
    )
    .option(
      '--aws',
      'require an AWS session (default: get one when the CLI has an aws plugin)',
    )
    .option('--no-aws', 'start without an AWS session')
    .option('-s, --stage <name>', 'stage name')
    .option('-p, --port <number>', 'port (0 = random free port)')
    .option('-V, --verbose', 'verbose output')
    .action(
      async (opts: {
        register?: boolean;
        openapi?: boolean;
        local?: boolean | string;
        aws?: boolean;
        stage?: string;
        port?: string | number;
        verbose?: boolean;
      }) => {
        const root = repoRoot();

        // register/openapi defaults (on); explicit negations take precedence.
        const register =
          opts.register === true
            ? true
            : (opts as unknown as { noRegister?: boolean }).noRegister
              ? false
              : true;
        const openapi =
          opts.openapi === true
            ? true
            : (opts as unknown as { noOpenapi?: boolean }).noOpenapi
              ? false
              : true;

        // local mode parsing
        const raw = opts.local;
        let local: false | 'inline' | 'offline' = 'inline';
        if (raw === 'inline' || raw === 'offline') local = raw;
        else if (raw === true) local = 'inline';
        else if (raw === 'false') local = false;

        const port =
          typeof opts.port === 'string'
            ? Number(opts.port)
            : typeof opts.port === 'number'
              ? opts.port
              : undefined;

        const config = readConfig();
        const verbose = !!opts.verbose;
        // --aws / --no-aws beat the config.
        const awsMode: AwsMode =
          opts.aws === undefined
            ? (config.aws ?? 'auto')
            : opts.aws
              ? 'always'
              : 'never';

        await runDev(root, {
          register,
          openapi,
          local,
          ...(typeof opts.stage === 'string' ? { stage: opts.stage } : {}),
          ...(config.stage === undefined ? {} : { configStage: config.stage }),
          ...(typeof port === 'number' ? { port } : {}),
          verbose,
          aws: createDevAwsSession(cli, awsMode, verbose),
        });
      },
    );
};

/**
 * The smoz get-dotenv plugin: mounts init, add, register, openapi and dev
 * under the `smoz` namespace of a host CLI (`vc smoz openapi --verbose`).
 * Exported from `@karmaniverous/smoz/cli`.
 */
export const smozPlugin = (): PluginWithInstanceHelpers => {
  const plugin = definePlugin({
    ns: 'smoz',
    configSchema: smozPluginConfigSchema,
    setup: (cli) => {
      setupSmozCommands(cli, () => plugin.readConfig(cli));
    },
  });
  return plugin;
};
