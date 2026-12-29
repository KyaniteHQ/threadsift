import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

import cloudflareConfig from "./cloudflare.config.ts";
import { answerFromOutside } from "./test-worker/outside.ts";

const { worker } = cloudflareConfig({ mode: undefined, isPreview: false });

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./.cloudflare/output/v1/workers/default/bundle/index.js",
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
          THREADSIFT_PUBLIC_ORIGIN: "https://instance.test",
          THREADSIFT_SECRET_KEY: "0".repeat(64),
          THREADSIFT_X_API_ORIGIN: "https://x-api.test",
          THREADSIFT_BACKUP_ENDPOINT: "https://bucket.test",
          THREADSIFT_BACKUP_BUCKET: "copies",
          THREADSIFT_BACKUP_ACCESS_KEY_ID: "copy-key-id",
          THREADSIFT_BACKUP_SECRET_ACCESS_KEY: "copy-secret-key",
        },
        outboundService: answerFromOutside,
      },
    }),
  ],
  test: { include: ["test-worker/**/*.test.ts"], testTimeout: 30_000 },
});
