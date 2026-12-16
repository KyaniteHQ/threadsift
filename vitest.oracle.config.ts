import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["oracles/**/*oracle*.test.ts", "oracles/**/*-known-defects.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
