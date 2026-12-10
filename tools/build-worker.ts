import { rmSync } from "node:fs";

import { build } from "esbuild";

const outdir = "dist/worker-modules";

rmSync(outdir, { recursive: true, force: true });

await build({
  entryPoints: ["src/targets/worker/index.ts"],
  outdir,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  conditions: ["workerd", "worker", "browser"],
  external: ["cloudflare:*"],
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    turndown: "turndown/lib/turndown.cjs.js",
    "@mixmark-io/domino": "@mixmark-io/domino/lib/index.js",
  },
  sourcemap: true,
});
