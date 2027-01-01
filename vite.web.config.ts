import { readFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { Features } from "lightningcss";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

import manifest from "./package.json" with { type: "json" };
import { diagramPagePlugin } from "./tools/diagram-page.ts";
import { themeScriptPlugin } from "./tools/theme-script.ts";
import { workerHeadersPlugin } from "./tools/worker-headers.ts";

const apiUrl = process.env["THREADSIFT_API_URL"] ?? "http://127.0.0.1:8080";

const VITE_DENIES = [".env", ".env.*", "*.{crt,pem}", "**/.git/**"];

const PRIVATE_FILES = [
  "**/.dev.vars*",
  "**/.data/**",
  "**/.cloudflare/**",
  "**/docs/private/**",
  "**/design/prototype/data.json",
  "**/design/prototype/img/**",
];

const SHARED = /\/(web\/src|design\/system|src\/core\/contract)\//u;

const ENTITY_DECODER = "decode-named-character-reference";

function entitiesFromTable(): Plugin {
  return {
    name: "threadsift-entities-from-table",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (source !== ENTITY_DECODER) return null;

      const found = await this.resolve(source, importer, { ...options, skipSelf: true });

      return found === null ? null : { ...found, id: found.id.replace("index.dom.js", "index.js") };
    },
  };
}

export default defineConfig({
  publicDir: "web/public",
  optimizeDeps: { entries: ["index.html"] },
  css: { lightningcss: { exclude: Features.DirSelector } },
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    themeScriptPlugin(),
    workerHeadersPlugin(),
    diagramPagePlugin(),
    entitiesFromTable(),
    {
      name: "threadsift-font-licenses",
      applyToEnvironment: ({ name }) => name === "client",
      generateBundle() {
        const fontsource = Object.keys(manifest.devDependencies)
          .filter(
            (name) => name.startsWith("@fontsource/") || name.startsWith("@fontsource-variable/"),
          )
          .map((name) => {
            const license = readFileSync(new URL(import.meta.resolve(`${name}/LICENSE`)), "utf8");
            return `${name}\n\n${license}`;
          });
        const smartFonts = `smart-fonts, https://github.com/blakecyze/smart-fonts\n\n${readFileSync(new URL("design/system/fonts/LICENSE", import.meta.url), "utf8")}`;
        const temml = `temml, https://temml.org\n\n${readFileSync(new URL(import.meta.resolve("temml/LICENSE")), "utf8")}`;
        this.emitFile({
          type: "asset",
          fileName: "font-licenses.txt",
          source: [...fontsource, smartFonts, temml].join("\n\n"),
        });
      },
    },
  ],
  build: {
    outDir: "dist/web",
    assetsInlineLimit: 0,
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "zod", test: /(node_modules\/zod\/|zod-jitless)/u, priority: 2 },
            {
              name: "vendor",
              test: /node_modules\/.*\.[cm]?js$/u,
              priority: 1,
              tags: ["$initial"],
            },
            { name: "shared", test: SHARED, minShareCount: 2, tags: ["$initial"] },
          ],
        },
      },
    },
  },
  server: {
    fs: { deny: [...VITE_DENIES, ...PRIVATE_FILES] },
    proxy: { "/api": apiUrl, "/share": apiUrl },
  },
});
