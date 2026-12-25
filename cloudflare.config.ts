import { bindings, defineConfig, triggers } from "cf/config";

const LIVE_WORKER = "threadsift-live";

const OWN_WORKER = "threadsift";

const MODES = new Set([undefined, "live", "production", "development"]);

const BINDINGS_SET_OUTSIDE = ["plain_text", "json", "secret_text", "secret_key"];

export default defineConfig(({ mode }) => {
  if (!MODES.has(mode)) {
    throw new Error(`Unknown mode ${String(mode)}: use live or none`);
  }

  const live = mode === "live";
  const name = live
    ? LIVE_WORKER
    : (process.env["CLOUDFLARE_CI_OVERRIDE_WORKER_NAME"] ?? OWN_WORKER);
  const database = (live ? undefined : process.env["THREADSIFT_DATABASE"]) ?? name;
  const bucket = (live ? undefined : process.env["THREADSIFT_BUCKET"]) ?? `${name}-files`;
  const queue = `${name}-jobs`;

  return {
    worker: {
      name,
      entrypoint: "src/targets/worker/index.ts",
      compatibilityDate: "2026-11-19",
      compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      ...(live ? { workersDev: true } : null),
      previewUrls: false,
      assets: { runWorkerFirst: ["/api/*", "/share", "/mcp"] },
      env: {
        DB: bindings.d1({ name: database }),
        FILES: bindings.r2({ name: bucket }),
        JOBS: bindings.queue({ name: queue }),
        AI: bindings.ai(),
        ASSETS: bindings.assets(),
        ...(live || mode === "development"
          ? { THREADSIFT_SECRET_KEY: bindings.secret(), SETUP_CODE: bindings.secret() }
          : null),
      },
      triggers: [
        triggers.queue({ name: queue, maxBatchSize: 1 }),
        triggers.scheduled({ schedule: "* * * * *" }),
      ],
      unsafe: {
        metadata: {
          keep_bindings: BINDINGS_SET_OUTSIDE,
        },
      },
      limits: { cpuMs: 300_000, subrequests: 30_000 },
      observability: {
        enabled: true,
        headSamplingRate: 1,
        logs: { enabled: true, headSamplingRate: 1, invocationLogs: true },
        redactQueryString: true,
      },
    },
  };
});
