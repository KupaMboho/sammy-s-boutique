import { defineConfig } from "vitest/config";

/**
 * Pure tests only: the migration runner against real SQLite (node:sqlite, built
 * into Node 22.5+, no extra dependency) and the seed-import planner. Anything
 * that needs React Native is tested in Phase 1's component tests.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
