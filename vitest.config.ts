import { join } from "node:path";

import { defineConfig } from "vitest/config";
import { z } from "zod";

import { TestParts } from "./tools/test-parts.ts";

const TEST_LIMIT_MS = 120_000;

const junitDir = z.string().min(1).safeParse(process.env["THREADSIFT_JUNIT_DIR"]).data;

export default defineConfig({
  test: {
    dir: "test",
    include: ["**/*.test.*", "**/*[-_]test.*", "**/test-*.*"],
    isolate: false,
    maxWorkers: process.env["CI"] === undefined ? "50%" : "100%",
    execArgv: ["--disable-warning=ExperimentalWarning"],
    allowOnly: false,
    restoreMocks: true,
    sequence: { hooks: "list", sequencer: TestParts },
    testTimeout: TEST_LIMIT_MS,
    hookTimeout: TEST_LIMIT_MS,
    globalSetup: "./tools/test-scratch.ts",
    setupFiles: ["./tools/checks/test-network-guard.ts", "./test/plan-guard.ts"],
    reporters: [
      "minimal",
      "./tools/test-passed-per-file.ts",
      ...(junitDir === undefined ? [] : ["junit"]),
    ],
    outputFile: junitDir === undefined ? {} : { junit: join(junitDir, "core.xml") },
  },
});
