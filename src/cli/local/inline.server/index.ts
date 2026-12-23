/**
 * Inline HTTP dev server (module entry).
 *
 * Decomposed from the original single-file implementation to improve
 * readability and maintainability:
 * - loaders.ts: register/app/serverless.ts loaders
 * - routes.ts: route table construction
 * - listener.ts: request routing and handler invocation
 * - http.ts: request/event mapping helpers
 * - binaryMediaTypes.ts: API Gateway binary body encoding rules
 * - functionEnvs.ts: the environment each function is assigned
 * - functionWorker.ts, worker.ts: one worker thread per function
 */
import http from 'node:http';

import { readLocalEnvKeys } from '@/src/serverless/functionEnv';

import { buildFunctionEnvs } from './functionEnvs';
import { createWorkerHandler } from './functionWorker';
import { createListener } from './listener';
import {
  type AppLike,
  binaryMediaTypesFrom,
  loadApp,
  loadRegisters,
  loadServerlessConfig,
} from './loaders';
import { buildRoutes, type Route } from './routes';

const start = async (): Promise<void> => {
  const root = process.cwd();
  // Ensure register side-effects are loaded so the registry has routes
  await loadRegisters(root);
  // Load the App instance from the same TS source as the registers
  const app: AppLike = await loadApp(root);
  const loaded = await loadServerlessConfig(root);
  // This process keeps the whole local environment, as a deploy does; each
  // function gets only its own.
  const { envs, notice } = buildFunctionEnvs({
    app,
    config: loaded.config,
    stage: process.env.SMOZ_STAGE ?? 'dev',
    localEnvKeys: readLocalEnvKeys(process.env) ?? [],
    source: process.env,
  });
  if (notice) console.warn(`[inline] ${notice}`);
  const routes: Route[] = buildRoutes(root, app, (fn) =>
    createWorkerHandler({ ...fn, env: envs[fn.name] ?? {} }),
  );
  // Encode request bodies as the deployed API Gateway would.
  const binary = binaryMediaTypesFrom(loaded);

  const portEnv = process.env.SMOZ_PORT;
  const port =
    typeof portEnv === 'string' && portEnv.length > 0 ? Number(portEnv) : 0;

  const server = http.createServer(createListener(routes, binary.types));

  server.listen(port, () => {
    const addr = server.address();
    const resolved =
      typeof addr === 'object' && addr && 'port' in addr
        ? (addr as { port: number }).port
        : port;

    // Print route table
    // Keep output consistent with existing tests:
    // "[inline] listening on http://localhost:<port>"
    console.log('[inline] listening on http://localhost:' + String(resolved));
    const header = '[inline] routes:\n';
    if (routes.length === 0) {
      console.log(header + '  (none found)');
    } else {
      const body = routes
        .map(
          (r) =>
            '  ' +
            r.method.padEnd(6) +
            ' ' +
            r.pattern +
            '  ->  ' +
            r.handlerRef,
        )
        .join('\n');
      console.log(header + body);
    }
    console.log(
      '[inline] binaryMediaTypes: ' +
        (binary.types.length > 0 ? binary.types.join(', ') : '(none)') +
        ' from ' +
        binary.source,
    );
  });
};

// Start immediately when run via tsx
void start();
