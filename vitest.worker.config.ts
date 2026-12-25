import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

import cloudflareConfig from "./cloudflare.config.ts";
import { answerFromOutside } from "./test-worker/outside.ts";

const { worker } = cloudflareConfig({ mode: undefined, isPreview: false });

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./dist/worker-modules/index.mjs",
      remoteBindings: false,
      miniflare: {
        compatibilityDate: worker.compatibilityDate,
        compatibilityFlags: worker.compatibilityFlags,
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
