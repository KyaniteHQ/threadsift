import { bindings, defineConfig, triggers } from "cf/config";

const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

const BINDINGS_SET_OUTSIDE = ["plain_text", "json", "secret_text", "secret_key"];

export default defineConfig(({ mode }) => {
  if (mode !== undefined && mode !== "live" && mode !== "local") {
    throw new Error(`Unknown mode ${mode}: use live, local or none`);
  }

  const name = mode === "live" ? "threadsift-live" : "threadsift";

  return {
    worker: {
      name,
      entrypoint: "dist/worker-modules/index.mjs",
      compatibilityDate: "2026-11-19",
      compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      ...(mode === "live" ? { workersDev: true } : null),
      previewUrls: false,
      assets: { runWorkerFirst: ["/api/*", "/share", "/mcp"] },
      env: {
        DB: bindings.d1(mode === "local" ? { name, id: LOCAL_DATABASE_ID } : { name }),
        FILES: bindings.r2({ name: `${name}-files` }),
        JOBS: bindings.queue({ name: `${name}-jobs` }),
        AI: bindings.ai(),
        ASSETS: bindings.assets(),
        ...(mode === "local"
          ? null
          : { THREADSIFT_SECRET_KEY: bindings.secret(), SETUP_CODE: bindings.secret() }),
      },
      triggers: [
        triggers.queue({ name: `${name}-jobs`, maxBatchSize: 1 }),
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
