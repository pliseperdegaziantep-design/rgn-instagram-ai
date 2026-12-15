import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://rgn:rgn@localhost:5432/rgn_test', AI_PROVIDER: 'mock', STORAGE_DIR: './storage-test', FIRST_USER_IS_ADMIN: 'true', AUTH_RATE_LIMIT: '1000', META_APP_ID: 'test-meta-app', META_APP_SECRET: 'test-meta-secret', META_VERIFY_TOKEN: 'test-verify', META_GRAPH_BASE: 'http://127.0.0.1:4799' },
  },
});
