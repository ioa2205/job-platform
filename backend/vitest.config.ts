import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgres://jobassistant:jobassistant@localhost:5433/jobassistant_test",
      AI_PROVIDER: "none",
      AI_BUDGET_ENFORCED: "false",
      TELEGRAM_BOT_TOKEN: "",
      UPLOAD_DIR: "./.test-uploads",
      CORS_ORIGINS: "http://localhost:5173",
      RATE_LIMIT_PER_MINUTE: "10000",
      AUTH_RATE_LIMIT_PER_MINUTE: "10000",
      // test/admin-second-step.test.ts turns it on; the other admin tests sign in without an authenticator app.
      ADMIN_SECOND_STEP: "false",
      HH_CLIENT_ID: "test-client",
      HH_CLIENT_SECRET: "test-secret",
      HH_APP_TOKEN: "",
    },
    globalSetup: ["./test/global-setup.ts"],
    // Database tests share one schema; run files one after another.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
