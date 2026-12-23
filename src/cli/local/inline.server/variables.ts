/**
 * Resolves the Serverless variables that have a value without AWS, such as a
 * stage param, for the inline dev server. Pure.
 *
 * @module
 */

/** The parts of a `serverless.ts` config the inline server reads. */
export interface ServerlessConfig {
  provider?: { environment?: Record<string, unknown>; region?: unknown };
  functions?: unknown;
  stages?: StageParams;
  [key: string]: unknown;
}

/** Serverless `stages`: the params of each stage, and `default`'s. */
export type StageParams = Partial<
  Record<string, { params?: Record<string, unknown> }>
>;

/** What variables resolve against. */
export interface VariableContext {
  stage: string;
  stages: StageParams;
  config: ServerlessConfig;
  source: NodeJS.ProcessEnv;
}

/** The innermost variable: its text holds no other one. */
const INNERMOST = /\$\{([^${}]*)\}/;
/** Ends a variable that refers to itself. */
const MAX_STEPS = 100;

/** Walk `self:` paths such as `provider.stage`. */
const at = (root: unknown, dotted: string): unknown =>
  dotted
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[key]
          : undefined,
      root,
    );

/** The value of one `source:address`, or of a quoted fallback. */
const lookUp = (term: string, ctx: VariableContext): unknown => {
  const literal = /^(['"])(.*)\1$/.exec(term);
  if (literal) return literal[2];
  const colon = term.indexOf(':');
  const address = term.slice(colon + 1);
  switch (term.slice(0, Math.max(colon, 0))) {
    case 'param':
      return (
        ctx.stages[ctx.stage]?.params?.[address] ??
        ctx.stages.default?.params?.[address]
      );
    case 'env':
      return ctx.source[address];
    case 'self':
      return at(ctx.config, address);
    case 'opt':
    case 'sls':
      return address === 'stage' ? ctx.stage : undefined;
    case 'aws':
      return address === 'region' ? ctx.config.provider?.region : undefined;
    default:
      return undefined;
  }
};

const scalar = (value: unknown): string | undefined =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? String(value)
    : undefined;

/**
 * Resolve an environment value of `serverless.ts`.
 *
 * Knows `param`, `env`, `self`, `opt:stage`, `sls:stage` and `aws:region`, with
 * comma-separated fallbacks. Anything else (`ssm`, `aws:accountId`, a
 * CloudFormation object) has no value locally.
 *
 * @returns the text, or `undefined` when a part of it can't be resolved
 */
export const resolveVariables = (
  value: unknown,
  ctx: VariableContext,
): string | undefined => {
  let text = scalar(value);
  for (let step = 0; text !== undefined && step < MAX_STEPS; step += 1) {
    const found = INNERMOST.exec(text);
    // A `${` left over is one that can't be read as a variable.
    if (!found) return text.includes('${') ? undefined : text;
    const resolved = (found[1] ?? '')
      .split(',')
      .map((term) => scalar(lookUp(term.trim(), ctx)))
      .find((r) => r !== undefined);
    text =
      resolved === undefined
        ? undefined
        : text.slice(0, found.index) +
          resolved +
          text.slice(found.index + found[0].length);
  }
  return undefined;
};
