/**
 * What a function needs from the local environment to run at all under the
 * inline dev server: AWS credentials and region, which Lambda gets from its
 * role, and a few system variables. Pure.
 *
 * @module
 */

/** Read by the AWS SDK for credentials, region and connection. */
const AWS_NAMES = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'AWS_CONFIG_FILE',
  'AWS_SHARED_CREDENTIALS_FILE',
  'AWS_SDK_LOAD_CONFIG',
  'AWS_CA_BUNDLE',
  'AWS_ROLE_ARN',
  'AWS_ROLE_SESSION_NAME',
  'AWS_WEB_IDENTITY_TOKEN_FILE',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
  'AWS_CONTAINER_CREDENTIALS_FULL_URI',
  'AWS_CONTAINER_AUTHORIZATION_TOKEN',
  'AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE',
  'AWS_EC2_METADATA_DISABLED',
  'AWS_EC2_METADATA_SERVICE_ENDPOINT',
  'AWS_EC2_METADATA_SERVICE_ENDPOINT_MODE',
  'AWS_LOGIN_CACHE_DIRECTORY',
  'AWS_IGNORE_CONFIGURED_ENDPOINT_URLS',
  'AWS_USE_DUALSTACK_ENDPOINT',
  'AWS_USE_FIPS_ENDPOINT',
];
/** `AWS_ENDPOINT_URL`, and `AWS_ENDPOINT_URL_<SERVICE>`. */
const AWS_ENDPOINT = /^AWS_ENDPOINT_URL(_|$)/;

const SYSTEM_NAMES = [
  'PATH',
  // Home and temp folders
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  // Locale
  'LANG',
  'LC_ALL',
  // Windows: home folders, and what it needs to start a process
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'PATHEXT',
];

/**
 * Pick those variables from `source`.
 *
 * Names are matched in any case, as Windows does (it has `Path`), and returned
 * as listed above: a worker's `process.env` is case-sensitive.
 *
 * @param source - the local environment
 * @param region - the region to use when `source` has none
 */
export const baseEnv = (
  source: NodeJS.ProcessEnv,
  region?: string,
): Record<string, string> => {
  const byName = new Map(
    Object.entries(source).map(([key, value]) => [key.toUpperCase(), value]),
  );
  const env: Record<string, string> = {};
  for (const name of [...AWS_NAMES, ...SYSTEM_NAMES]) {
    const value = byName.get(name.toUpperCase());
    if (value) env[name] = value;
  }
  for (const [name, value] of byName) {
    if (AWS_ENDPOINT.test(name) && value) env[name] = value;
  }
  // Lambda sets both.
  const used =
    byName.get('AWS_REGION') || byName.get('AWS_DEFAULT_REGION') || region;
  if (used) {
    env.AWS_REGION = used;
    env.AWS_DEFAULT_REGION = byName.get('AWS_DEFAULT_REGION') || used;
  }
  return env;
};
