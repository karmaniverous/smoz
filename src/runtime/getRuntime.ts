/**
 * Where the code runs: in AWS Lambda, or anywhere else (`smoz dev`, tests, the
 * CLI). Reads `process.env`; no other side effects.
 *
 * @module
 */

/** Where the code runs: in AWS Lambda, or locally. */
export type Runtime = 'local' | 'lambda';

/**
 * Tell whether the code runs in AWS Lambda.
 *
 * A handler gets the same value as `options.runtime`. Call this from code that
 * runs before any handler, such as a logger module. Don't use it to choose a
 * value in `app.config.ts` or `serverless.ts`: a deploy reads those on the
 * deploying machine, where this is `'local'`.
 *
 * Lambda reserves `AWS_LAMBDA_FUNCTION_NAME`, so only an emulator can set it
 * elsewhere: serverless-offline and `sam local` do, and also set a variable of
 * their own.
 *
 * @returns `'lambda'` in a deployed function, else `'local'` (unit tests
 * included)
 */
export const getRuntime = (): Runtime => {
  const { AWS_LAMBDA_FUNCTION_NAME, AWS_SAM_LOCAL, IS_OFFLINE } = process.env;
  return AWS_LAMBDA_FUNCTION_NAME && !IS_OFFLINE && !AWS_SAM_LOCAL
    ? 'lambda'
    : 'local';
};
