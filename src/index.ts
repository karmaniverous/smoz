/**
 * SMOZ — Serverless + Middy + OpenAPI + Zod
 *
 * Config-time entry point. Import from `@karmaniverous/smoz` for App setup,
 * schema definitions, types, and path utilities.
 *
 * For HTTP runtime (wrapHandler, middleware, transforms), import from
 * `@karmaniverous/smoz/http`.
 *
 * @packageDocumentation
 */

export { App } from './core/App';
export type { AppInit, ParamsKey } from './core/AppInit';
export type {
  DefineFunctionOptions,
  FunctionDefaults,
  FunctionNameContext,
  FunctionNameStyle,
  FunctionServerlessConfig,
} from './core/functionOptions';
/** Base event map schema (rest/http/sqs). Extend it in your App. */
export {
  type BaseEventTypeMap,
  baseEventTypeMapSchema,
} from './core/baseEventTypeMapSchema';
export type {
  DefineAppConfigInput,
  DefineAppConfigOutput,
  EnvKeysNode,
  EnvSchemaNode,
  GlobalEnvConfig,
  GlobalParamsNode,
  StageParamsNode,
} from './core/defineAppConfig';
export { defineAppConfig } from './core/defineAppConfig';
export type { StagesFactoryOutput } from './serverless/stagesFactory';

// Types
export type { FunctionConfig, MethodKey } from './types/FunctionConfig';
export type { FunctionEnv } from './types/FunctionEnv';
export type {
  DeclaredKeys,
  Handler,
  HandlerOptions,
  ShapedEvent,
} from './types/Handler';
export { type HttpContext, httpContexts } from './types/HttpContext';
export type { LambdaEvent } from './types/LambdaEvent';
export type { ConsoleLogger } from './types/Loggable';
export type { SecurityContextHttpEventMap } from './types/SecurityContextHttpEventMap';

// Where the code runs, for code outside a handler (handlers: options.runtime)
export { getRuntime, type Runtime } from './runtime/getRuntime';

// Path utilities (context → path mapping)
export { buildPathElements, inferContextFromPath } from './http/buildPath';

// Note: internal helpers (asApiMiddleware, httpZodValidator, shortCircuitHead,
// envBuilder functions, stagesFactory, etc.) are intentionally not re-exported
// from the public entry to keep the surface minimal and stable.

// Cross-platform path helpers (for templates and app config derivations).
// Small and stable; safe to include in the public surface.
export { dirFromHere, toPosixPath } from './util/path';
