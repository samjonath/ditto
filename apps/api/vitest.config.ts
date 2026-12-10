import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Dummy values so modules that read config can load. Integration tests need a real DATABASE_URL.
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://app:app@localhost:5433/app_test",
      ANTHROPIC_API_KEY: "test-key",
      VOYAGE_API_KEY: "test-key",
      NODE_ENV: "test",
      RUN_WORKER: "false",
    },
    fileParallelism: false,
    globalSetup: process.env.SKIP_DB_TESTS ? [] : ["./test/global-setup.ts"],
    exclude: process.env.SKIP_DB_TESTS ? ["test/api.test.ts", "**/node_modules/**"] : ["**/node_modules/**"],
  },
});
