import { defineConfig } from "vitest/config";

/** Document exports can be verified without a database, AI provider or running API. */
export default defineConfig({
  test: {
    include: ["test/cv-pdf.test.ts", "test/cv-generation.test.ts", "test/materials.test.ts"],
    env: { NODE_ENV: "test", AI_PROVIDER: "none", AI_BUDGET_ENFORCED: "false", TELEGRAM_BOT_TOKEN: "" },
    fileParallelism: false,
    testTimeout: 30000,
  },
});
