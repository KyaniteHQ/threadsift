import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { bindings, triggers } from "cf/config";
import { parse } from "jsonc-parser";
import { describe, it } from "vitest";
import { z } from "zod";

import cloudflareConfig from "../cloudflare.config.ts";
import buildSettings from "../wrangler.config.ts";

const ResourcesSchema = z.strictObject({
  d1_databases: z.tuple([z.strictObject({ binding: z.literal("DB"), database_name: z.string() })]),
  r2_buckets: z.tuple([z.strictObject({ binding: z.literal("FILES"), bucket_name: z.string() })]),
  ai: z.strictObject({ binding: z.literal("AI") }),
  queues: z.strictObject({
    producers: z.tuple([z.strictObject({ binding: z.literal("JOBS"), queue: z.string() })]),
    consumers: z.tuple([z.strictObject({ queue: z.string(), max_batch_size: z.number() })]),
  }),
});

const DeployedSchema = z.strictObject({
  ...ResourcesSchema.shape,
  $schema: z.string(),
  name: z.string(),
  main: z.string(),
  build: z.strictObject({ command: z.string(), watch_dir: z.array(z.string()) }),
  no_bundle: z.boolean(),
  find_additional_modules: z.boolean(),
  rules: z.array(z.unknown()),
  preview_urls: z.boolean(),
  compatibility_date: z.string(),
  compatibility_flags: z.array(z.string()),
  assets: z.strictObject({
    directory: z.string(),
    binding: z.literal("ASSETS"),
    run_worker_first: z.array(z.string()),
  }),
  triggers: z.strictObject({ crons: z.tuple([z.string()]) }),
  limits: z.strictObject({ cpu_ms: z.number(), subrequests: z.number() }),
  observability: z.strictObject({
    enabled: z.boolean(),
    head_sampling_rate: z.number(),
    logs: z.strictObject({
      enabled: z.boolean(),
      head_sampling_rate: z.number(),
      invocation_logs: z.boolean(),
    }),
    redact_query_string: z.boolean(),
  }),
  env: z.strictObject({
    live: z.strictObject({
      ...ResourcesSchema.shape,
      workers_dev: z.boolean(),
      preview_urls: z.boolean(),
    }),
  }),
});

const deployed = DeployedSchema.parse(
  parse(readFileSync(join(import.meta.dirname, "..", "wrangler.jsonc"), "utf8")),
);

const MODES = [
  { mode: undefined, name: deployed.name, resources: deployed, own: {} },
  {
    mode: "live",
    name: `${deployed.name}-live`,
    resources: deployed.env.live,
    own: { workersDev: deployed.env.live.workers_dev },
  },
];

describe("cloudflare.config.ts and wrangler.config.ts say what wrangler.jsonc says, which the deploys still read", () => {
  for (const { mode, name, resources, own } of MODES) {
    it(`describes the same Worker with ${mode === undefined ? "no mode" : `the mode ${mode}`}`, () => {
      const [database] = resources.d1_databases;
      const [bucket] = resources.r2_buckets;
      const [producer] = resources.queues.producers;
      const [consumer] = resources.queues.consumers;
      const { logs, ...observability } = deployed.observability;

      assert.deepEqual(cloudflareConfig({ mode, isPreview: false }), {
        worker: {
          ...own,
          name,
          entrypoint: deployed.main,
          compatibilityDate: deployed.compatibility_date,
          compatibilityFlags: deployed.compatibility_flags,
          previewUrls: resources.preview_urls,
          assets: { runWorkerFirst: deployed.assets.run_worker_first },
          env: {
            DB: bindings.d1({ name: database.database_name }),
            FILES: bindings.r2({ name: bucket.bucket_name }),
            JOBS: bindings.queue({ name: producer.queue }),
            AI: bindings.ai(),
            ASSETS: bindings.assets(),
            THREADSIFT_SECRET_KEY: bindings.secret(),
            SETUP_CODE: bindings.secret(),
          },
          triggers: [
            triggers.queue({ name: consumer.queue, maxBatchSize: consumer.max_batch_size }),
            triggers.scheduled({ schedule: deployed.triggers.crons[0] }),
          ],
          unsafe: {
            metadata: { keep_bindings: ["plain_text", "json", "secret_text", "secret_key"] },
          },
          limits: { cpuMs: deployed.limits.cpu_ms, subrequests: deployed.limits.subrequests },
          observability: {
            enabled: observability.enabled,
            headSamplingRate: observability.head_sampling_rate,
            redactQueryString: observability.redact_query_string,
            logs: {
              enabled: logs.enabled,
              headSamplingRate: logs.head_sampling_rate,
              invocationLogs: logs.invocation_logs,
            },
          },
        },
      });
    });
  }

  it("builds the Worker the same way", () => {
    assert.deepEqual(buildSettings, {
      assetsDirectory: deployed.assets.directory,
      build: { command: deployed.build.command, watchDir: deployed.build.watch_dir },
      findAdditionalModules: deployed.find_additional_modules,
      noBundle: deployed.no_bundle,
      rules: deployed.rules,
      types: { generate: false },
    });
  });
});
