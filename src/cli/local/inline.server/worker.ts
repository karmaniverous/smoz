/**
 * Worker thread of the inline dev server: loads one function's handler module
 * and invokes it for each message. Its `process.env` is the function's own
 * (see functionWorker.ts).
 *
 * @module
 */
import { parentPort, workerData } from 'node:worker_threads';

import type { Context } from 'aws-lambda';

import { StubLambdaContext } from '@/src/runtime/lambdaContext';

import {
  asError,
  type FunctionWorkerData,
  type InvokeMessage,
  type ResultMessage,
} from './functionWorker';

type LambdaHandler = (event: unknown, context: Context) => Promise<unknown>;

const { moduleUrl, exportName, lateEnv, loaderNames } =
  workerData as FunctionWorkerData;

/** Lambda context stub passed to every inline handler. */
const lambdaContext = (): Context =>
  new StubLambdaContext({
    awsRequestId: String(Date.now()),
    functionName: 'inline',
    invokedFunctionArn: 'arn:inline',
    memoryLimitInMB: '256',
    remainingTimeInMillis: 30000,
  });

const load = async (): Promise<LambdaHandler> => {
  for (const name of loaderNames) Reflect.deleteProperty(process.env, name);
  const mod = (await import(moduleUrl)) as Record<string, unknown>;
  // Not earlier: tsx starts threads and processes of its own for the import, and
  // they would act on these.
  Object.assign(process.env, lateEnv);
  const handler = mod[exportName];
  if (typeof handler !== 'function')
    throw new Error(`${moduleUrl} has no function export "${exportName}"`);
  return handler as LambdaHandler;
};

const loaded = load();
// Each request reports it; until one does, it isn't unhandled.
loaded.catch(() => undefined);

const invoke = async ({ id, event }: InvokeMessage): Promise<ResultMessage> => {
  let handler: LambdaHandler;
  try {
    handler = await loaded;
  } catch (error) {
    return { id, error: asError(error).message, failedToLoad: true };
  }
  try {
    const result = await handler(event, lambdaContext());
    return { id, result: JSON.stringify(result) };
  } catch (error) {
    return { id, error: asError(error).message, failedToLoad: false };
  }
};

parentPort?.on('message', (message: InvokeMessage) => {
  void invoke(message).then((answer) => {
    parentPort?.postMessage(answer);
  });
});
