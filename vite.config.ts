import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { themeScriptPlugin } from "./tools/theme-script.ts";
import { workerHeadersPlugin } from "./tools/worker-headers.ts";

const apiUrl = process.env["THREADSIFT_API_URL"] ?? "http://127.0.0.1:8080";

const SHARED = /\/(web\/src|design\/system|src\/core\/contract)\//u;

export default defineConfig({
  root: "web",
  plugins: [
    react(),
    themeScriptPlugin(),
    workerHeadersPlugin(),
    {
      name: "threadsift-atkinson-font-display",
      enforce: "pre",
      transform: {
        filter: { id: /\/@fontsource-variable\/atkinson-hyperlegible-(?:next|mono)\/[^/]+\.css$/u },
        handler: (css) => css.replaceAll("font-display: swap", "font-display: optional"),
      },
    },
  ],
  build: {
    outDir: "../dist/web",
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
