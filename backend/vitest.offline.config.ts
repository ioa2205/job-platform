import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/candidate-*.test.ts", "test/lib.test.ts", "test/roles.test.ts", "test/matching.test.ts"],
    fileParallelism: false,
    maxWorkers: 1,
    hookTimeout: 30000,
    env: { NODE_ENV: "test", AI_PROVIDER: "none" },
  },
});
