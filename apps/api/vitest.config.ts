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
      // The suite signs up many users from one IP; the limit itself is tested by lowering it.
      SIGNUPS_PER_IP_PER_DAY: "1000",
    },
    fileParallelism: false,
    globalSetup: process.env.SKIP_DB_TESTS ? [] : ["./test/global-setup.ts"],
    exclude: process.env.SKIP_DB_TESTS ? ["test/api.test.ts", "**/node_modules/**"] : ["**/node_modules/**"],
  },
});
