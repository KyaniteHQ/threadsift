import { readFileSync } from "node:fs";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { parse } from "jsonc-parser";
import { defineConfig } from "vitest/config";
import { z } from "zod";

import { answerFromOutside } from "./test-worker/outside.ts";

const DeployedSchema = z.object({
  compatibility_date: z.string(),
  compatibility_flags: z.array(z.string()),
});

const deployed = DeployedSchema.parse(parse(readFileSync("wrangler.jsonc", "utf8")));

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./dist/worker-modules/index.mjs",
      remoteBindings: false,
      miniflare: {
        compatibilityDate: deployed.compatibility_date,
        compatibilityFlags: deployed.compatibility_flags,
        d1Databases: ["DB"],
        r2Buckets: ["FILES"],
        queueProducers: { JOBS: "jobs" },
        queueConsumers: { jobs: { maxBatchSize: 1 } },
        bindings: {
          SETUP_CODE: "s".repeat(32),
          THREADSIFT_SECRET_KEY: "0".repeat(64),
          THREADSIFT_X_API_ORIGIN: "https://x-api.test",
          TEST_MIGRATIONS: await readD1Migrations("migrations"),
        },
        outboundService: answerFromOutside,
      },
    })),
  ],
  test: { include: ["test-worker/**/*.test.ts"], testTimeout: 30_000 },
});
