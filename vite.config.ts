import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, mergeConfig } from "vite";

import web from "./vite.web.config.ts";

export default defineConfig(
  mergeConfig(web, {
    plugins: [cloudflare({ remoteBindings: false, types: { generate: false } })],
    environments: { ssr: { build: { sourcemap: true } } },
  }),
);
