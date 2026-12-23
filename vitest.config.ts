import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    // Show a test's console output only when it fails.
    silent: 'passed-only',
    environment: 'node',
    // Many tests start processes (git, git-cliff, the CLI). With every core busy
    // on Windows, one can take longer than the default 5 seconds.
    testTimeout: 30_000,
    // Avoid picking up transformed caches and keep node_modules excluded
    exclude: [
      ...configDefaults.exclude,
      '**/.tsbuild/**',
      '**/.rollup.cache/**',
    ],
  },
});
