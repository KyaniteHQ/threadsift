import { defineConfig } from "vitest/config";

import base from "../../vitest.config.ts";

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    dir: import.meta.dirname,
    include: ["*.case.ts"],
    maxWorkers: 1,
    reporters: ["json"],
    outputFile: {},
  },
});
