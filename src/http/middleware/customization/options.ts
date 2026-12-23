/**
 * HTTP stack option resolution.
 *
 * Merges every option layer (app, function defaults, profile, function) into
 * the options the stack is built from. Kept free of runtime imports (no
 * Middy) so the registry can check a function's resolved options at
 * definition time without loading the HTTP stack.
 */
import { selectHttpProfile } from './profile';
import type {
  AppHttpConfig,
  FunctionHttpConfig,
  HttpStackOptions,
} from './types';

/** The option layers of one function. */
export interface HttpOptionLayers {
  functionName: string;
  /**
   * Base content type, below every other layer (e.g.
   * `functionDefaults.contentType`). Built-in default `application/json`.
   */
  contentType?: string | undefined;
  /**
   * The function's own top-level `contentType`. Beats `app.defaults`,
   * `fnDefaults` and the profile; only `fn.options.contentType` beats it.
   */
  fnContentType?: string | undefined;
  app?: AppHttpConfig | undefined;
  /** App-wide per-function default (`functionDefaults.http`). */
  fnDefaults?: FunctionHttpConfig | undefined;
  fn?: FunctionHttpConfig | undefined;
}

/**
 * Resolve a function's stack options.
 *
 * Layers merge key by key, lowest to highest: `contentType` \<
 * `app.defaults` \< `fnDefaults.options` \< the selected profile \<
 * `fnContentType` \< `fn.options`.
 *
 * @param layers - the function's option layers
 * @returns the merged options, with `contentType` always set and lower-cased
 * @throws Error when the selected profile isn't a key of `app.profiles`
 */
export const resolveHttpOptions = (
  layers: HttpOptionLayers,
): HttpStackOptions & { contentType: string } => {
  const { contentType, fnContentType, app, fnDefaults, fn } = layers;
  const base = contentType ?? 'application/json';
  const merged: HttpStackOptions = {
    contentType: base,
    ...app?.defaults,
    ...fnDefaults?.options,
    ...selectHttpProfile(layers),
    ...(fnContentType ? { contentType: fnContentType } : {}),
    ...fn?.options,
  };
  return {
    ...merged,
    contentType: (merged.contentType ?? base).toLowerCase(),
  };
};

/**
 * The full stack replacement a function uses: its own `http.replace` when the
 * key is set, else `functionDefaults.http.replace`.
 *
 * @param layers - the function's option layers
 * @returns the replacement, or undefined when the default stack is built
 */
export const resolveHttpReplace = ({
  fnDefaults,
  fn,
}: HttpOptionLayers): FunctionHttpConfig['replace'] =>
  ({ ...fnDefaults, ...fn }).replace;
