import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";

import { build } from "esbuild";

const outdir = "dist/worker-modules";

const { outputFiles } = await build({
  write: false,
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

for (const { path, contents } of outputFiles) {
  if (existsSync(path) && readFileSync(path).equals(contents)) continue;

  const written = `${path}.${String(process.pid)}.tmp`;

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(written, contents);
  renameSync(written, path);
}

const built = new Set(outputFiles.map(({ path }) => path));

for (const entry of readdirSync(outdir, { recursive: true, withFileTypes: true })) {
  const path = resolve(entry.parentPath, entry.name);

  if (entry.isFile() && !built.has(path) && !path.endsWith(".tmp")) rmSync(path, { force: true });
}
