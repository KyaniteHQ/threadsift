import { readFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { Features } from "lightningcss";
import { defineConfig } from "vite";

import manifest from "./package.json" with { type: "json" };
import { themeScriptPlugin } from "./tools/theme-script.ts";
import { workerHeadersPlugin } from "./tools/worker-headers.ts";

const apiUrl = process.env["THREADSIFT_API_URL"] ?? "http://127.0.0.1:8080";

const LATIN_ONLY =
  /\/@fontsource(?:-variable)?\/(?:belleza|besley|cutive|inter|libre-caslon-condensed|libre-caslon-text|libre-franklin|literata|national-park|ysabeau-office)\/[^/]+\.css$/u;
const LATIN_FACE = /^\/\* \S+-latin(?:-ext)?-\S+ \*\//u;

const SHARED = /\/(web\/src|design\/system|src\/core\/contract)\//u;

export default defineConfig({
  root: "web",
  css: { lightningcss: { exclude: Features.DirSelector } },
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    themeScriptPlugin(),
    workerHeadersPlugin(),
    {
      name: "threadsift-font-licenses",
      generateBundle() {
        const notices = Object.keys(manifest.devDependencies)
          .filter(
            (name) => name.startsWith("@fontsource/") || name.startsWith("@fontsource-variable/"),
          )
          .map((name) => {
            const license = readFileSync(new URL(import.meta.resolve(`${name}/LICENSE`)), "utf8");
            return `${name}\n\n${license}`;
          });
        this.emitFile({
          type: "asset",
          fileName: "font-licenses.txt",
          source: notices.join("\n\n"),
        });
      },
    },
    {
      name: "threadsift-atkinson-font-display",
      enforce: "pre",
      transform: {
        filter: { id: /\/@fontsource-variable\/atkinson-hyperlegible-(?:next|mono)\/[^/]+\.css$/u },
        handler(css, id) {
          const optional = css.replaceAll(/font-display:\s*swap\b/gu, "font-display: optional");
          if (optional === css) throw new Error(`No font-display: swap declaration in ${id}`);
          return optional;
        },
      },
    },
    {
      name: "threadsift-style-font-subsets",
      enforce: "pre",
      transform: {
        filter: { id: LATIN_ONLY },
        handler(css, id) {
          const latin = css.split(/(?=^\/\* )/mu).filter((face) => LATIN_FACE.test(face));
          if (latin.length === 0) throw new Error(`No Latin face in ${id}`);
          return latin.join("");
        },
      },
    },
  ],
  build: {
    outDir: "../dist/web",
    assetsInlineLimit: 0,
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "zod", test: /(node_modules\/zod\/|zod-jitless)/u, priority: 2 },
            { name: "shared", test: SHARED, minShareCount: 2, tags: ["$initial"] },
          ],
        },
      },
    },
  },
  server: {
    fs: { allow: [".."] },
    proxy: { "/api": apiUrl, "/share": apiUrl },
  },
});
