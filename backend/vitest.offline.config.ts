import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "test/candidate-*.test.ts",
      "test/lib.test.ts",
      "test/employer-assistant.test.ts",
      "test/employer-writing.test.ts",
      "test/hiring-review-rules.test.ts",
      "test/coverage.test.ts",
      "test/roles.test.ts",
      "test/matching.test.ts",
      "test/serverless-idle.test.ts",
      "test/serverless-workers.test.ts",
      "test/serverless-config.test.ts",
      "test/serverless-readiness.test.ts",
    ],
    fileParallelism: false,
    maxWorkers: 1,
    hookTimeout: 30000,
    env: { NODE_ENV: "test", AI_PROVIDER: "none" },
  },
});
