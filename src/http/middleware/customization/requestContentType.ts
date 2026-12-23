/**
 * Definition-time check for a request body type set as `contentType`.
 *
 * `contentType` is the response's media type. Setting it to a form type, as
 * if it described the request body, makes content negotiation answer 406 to
 * clients that accept only JSON. Writes a warning; no other side effects.
 */
import {
  type HttpOptionLayers,
  resolveHttpOptions,
  resolveHttpReplace,
} from './options';

/** Form types, which describe request bodies, and how to accept each one. */
const FORM_TYPES: ReadonlyMap<string, string> = new Map([
  [
    'multipart/form-data',
    'To accept uploads, set http.options.multipartBodyParser instead (e.g. {}).',
  ],
  [
    'application/x-www-form-urlencoded',
    'The request body needs no contentType to be accepted.',
  ],
]);

/**
 * Warn when a function's resolved response content type is a form type.
 *
 * Checks the type the stack will use, whichever layer set it. A function with
 * `http.replace` (its own, or the app-wide default's) builds its own stack,
 * which ignores `contentType`, so it is skipped.
 *
 * @param layers - the function's option layers
 * @throws Error when the selected profile isn't a key of `app.profiles`
 */
export const warnRequestContentType = (layers: HttpOptionLayers): void => {
  const { contentType } = resolveHttpOptions(layers);
  if (resolveHttpReplace(layers)?.stack) return;
  const advice = FORM_TYPES.get(contentType.replace(/;.*/, '').trim());
  if (!advice) return;
  console.warn(
    `[smoz] Function '${layers.functionName}' has the response content type '${contentType}'. ` +
      'contentType describes the response, not the request body, so requests that accept only another type ' +
      '(e.g. Accept: application/json) get 406 Not Acceptable by default. ' +
      `Remove it from the function, or from the functionDefaults, http.defaults or profile that set it. ${advice}`,
  );
};
