/**
 * Runs one function in a Node worker thread of its own, so that its
 * `process.env` holds only what it is assigned. Starts the worker on the first
 * request and keeps it, like a Lambda cold start.
 *
 * @module
 */
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

/** What the worker needs to load the function (see worker.ts). */
export interface FunctionWorkerData {
  /** File URL of the handler module. */
  moduleUrl: string;
  exportName: string;
  /** Variables Node would act on as it starts; set once the module has loaded. */
  lateEnv: Record<string, string>;
}

/** A request to the worker. */
export interface InvokeMessage {
  id: number;
  event: APIGatewayProxyEvent;
}

/** The worker's answer. The result is JSON, as in Lambda. */
export type ResultMessage =
  | { id: number; result: string | undefined }
  | { id: number; error: string; failedToLoad: boolean };

/** Node reads these as it starts, before a handler can check the runtime. */
const LATE_NAMES = ['NODE_OPTIONS', 'NODE_PATH'];

/** The worker's module: built beside the server, or its source under tsx. */
const workerEntry = (): string =>
  fileURLToPath(
    new URL(
      import.meta.url.endsWith('.ts') ? './worker.ts' : './inline-worker.js',
      import.meta.url,
    ),
  );

type Pending = {
  resolve: (result: APIGatewayProxyResult) => void;
  reject: (error: Error) => void;
};

/**
 * Create the handler that runs a function in its own worker.
 *
 * When the worker ends (an uncaught error, `process.exit`, a module that fails
 * to load), its open requests fail and the next request starts a new one, which
 * also loads the code afresh.
 *
 * @param fn - the function: its name, handler module and environment
 */
export const createWorkerHandler = (fn: {
  name: string;
  moduleUrl: string;
  exportName: string;
  env: Readonly<Record<string, string>>;
}): ((event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>) => {
  const entries = Object.entries(fn.env);
  const isLate = ([key]: [string, string]) => LATE_NAMES.includes(key);
  let current: { worker: Worker; pending: Map<number, Pending> } | undefined;
  let nextId = 0;

  const start = () => {
    const workerData: FunctionWorkerData = {
      moduleUrl: fn.moduleUrl,
      exportName: fn.exportName,
      lateEnv: Object.fromEntries(entries.filter(isLate)),
    };
    const worker = new Worker(workerEntry(), {
      env: Object.fromEntries(entries.filter((e) => !isLate(e))),
      workerData,
    });
    const started = { worker, pending: new Map<number, Pending>() };
    const end = (error: Error) => {
      if (current === started) current = undefined;
      for (const { reject } of started.pending.values()) reject(error);
      started.pending.clear();
    };
    worker.on('message', (message: ResultMessage) => {
      // The module stays failed in that worker: the next request needs another.
      if ('error' in message && message.failedToLoad) {
        end(new Error(message.error));
        void worker.terminate();
        return;
      }
      const request = started.pending.get(message.id);
      started.pending.delete(message.id);
      if ('error' in message) request?.reject(new Error(message.error));
      else
        request?.resolve(
          JSON.parse(message.result ?? 'null') as APIGatewayProxyResult,
        );
    });
    worker.on('error', (error: Error) => {
      console.error(`[inline] ${fn.name}:`, error);
      end(error);
    });
    worker.on('exit', (code) => {
      end(new Error(`${fn.name} exited (code ${String(code)})`));
    });
    return started;
  };

  return (event) =>
    new Promise((resolve, reject) => {
      current ??= start();
      const id = nextId++;
      current.pending.set(id, { resolve, reject });
      const message: InvokeMessage = { id, event };
      current.worker.postMessage(message);
    });
};
