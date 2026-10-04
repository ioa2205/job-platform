import { defineConfig } from "vitest/config";

/** Document exports can be verified without a database, AI provider or running API. */
export default defineConfig({
  test: {
    include: ["test/cv-pdf.test.ts"],
    fileParallelism: false,
    testTimeout: 30000,
  },
});
