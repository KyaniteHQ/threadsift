import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({
  assetsDirectory: "./dist/web",
  build: { command: "node tools/build-worker.ts", watchDir: ["src", "tools/build-worker.ts"] },
  findAdditionalModules: true,
  noBundle: true,
  rules: [{ type: "ESModule", globs: ["**/*.mjs"] }],
  types: { generate: false },
});
