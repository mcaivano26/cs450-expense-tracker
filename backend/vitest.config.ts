import { configDefaults, defineConfig } from 'vitest/config';

// The database tests (seed repeatability, F26B-32 edit verification) share one PostgreSQL database,
// so test files run one at a time instead of in parallel to keep their row counts from interfering.
export default defineConfig({
  test: {
    // `npm run build` compiles the tests into dist/ too; run only the TypeScript sources.
    exclude: [...configDefaults.exclude, 'dist/**'],
    fileParallelism: false,
    isolate: false,
    // Test-only signing key for the auth tests. Never use this value outside tests.
    env: {
      JWT_SECRET: 'test-only-jwt-secret-not-for-production',
      // The auth tests log in many times from one address. rateLimit.test.ts checks the limit itself.
      AUTH_RATE_LIMIT_MAX: '1000'
    }
  }
});
