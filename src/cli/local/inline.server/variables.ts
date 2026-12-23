/**
 * Resolves the Serverless variables that have a value without AWS, such as a
 * stage param, for the inline dev server. Pure.
 *
 * @module
 */

/** The parts of a `serverless.ts` config the inline server reads. */
export interface ServerlessConfig {
  /** `environment` is a map, or a variable that stands for one. */
  provider?: { environment?: unknown; region?: unknown };
  functions?: unknown;
  /** Params by stage, and `default`'s: the older place for them. */
  params?: Partial<Record<string, Record<string, unknown>>>;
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
/** Stands for the `$` of a `${…}` that is plain text. */
const TEXT_DOLLAR = '\0';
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

/** A literal fallback: single-quoted text, else JSON. */
const literalOf = (term: string): unknown => {
  if (/^'.*'$/.test(term)) return term.slice(1, -1);
  try {
    return JSON.parse(term) as unknown;
  } catch {
    return undefined;
  }
};

/** The value of one `source:address`, or of a literal fallback. */
const lookUp = (term: string, ctx: VariableContext): unknown => {
  const colon = term.indexOf(':');
  if (colon < 0 || /^(['"]).*\1$/.test(term)) return literalOf(term);
  const address = term.slice(colon + 1);
  switch (term.slice(0, colon)) {
    case 'param':
      return (
        ctx.stages[ctx.stage]?.params?.[address] ??
        ctx.config.params?.[ctx.stage]?.[address] ??
        ctx.stages.default?.params?.[address] ??
        ctx.config.params?.default?.[address]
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
 * As in Serverless, a `${…}` with neither a colon nor parentheses is plain text.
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
    if (!found)
      return text.includes('${')
        ? undefined
        : text.replaceAll(TEXT_DOLLAR, '$');
    const inner = found[1] ?? '';
    const resolved = /[:(]/.test(inner)
      ? inner
          .split(',')
          .map((term) => scalar(lookUp(term.trim(), ctx)))
          .find((r) => r !== undefined)
      : `${TEXT_DOLLAR}{${inner}}`;
    text =
      resolved === undefined
        ? undefined
        : text.slice(0, found.index) +
          resolved +
          text.slice(found.index + found[0].length);
  }
  return undefined;
};

/**
 * Resolve a map of `serverless.ts` that may be given as one variable, such as
 * `${self:custom.env}`.
 *
 * @returns the map, or `undefined` when the variable has no map locally
 */
export const resolveMap = (
  value: unknown,
  ctx: VariableContext,
): Record<string, unknown> | undefined => {
  if (value === undefined || value === null) return {};
  const found =
    typeof value === 'string' ? INNERMOST.exec(value)?.[1] : undefined;
  const map = found === undefined ? value : lookUp(found.trim(), ctx);
  return typeof map === 'object' && map !== null
    ? (map as Record<string, unknown>)
    : undefined;
};
