import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgres://jobassistant:jobassistant@localhost:5433/jobassistant_test",
      AI_PROVIDER: "none",
      TELEGRAM_BOT_TOKEN: "",
    },
    // Database tests share one schema; run files one after another.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
