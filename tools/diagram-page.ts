import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { build } from "vite";
import type { Plugin } from "vite";

import { DIAGRAM_PATH } from "../src/core/contract/diagram-address.ts";
import { DIAGRAM_HEADERS } from "../src/http/web-headers.ts";

const SCRIPT = fileURLToPath(new URL("../web/src/diagram-page/main.ts", import.meta.url));
const LIBRARY = createRequire(import.meta.url).resolve("mermaid/dist/mermaid.min.js");
const LICENSE = new URL("../LICENSE", new URL(`file://${LIBRARY}`));

const STYLE =
  "html,body{margin:0;height:100%;overflow:hidden}svg{display:block;width:100%;height:100%;max-width:none!important}@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}";

async function ownScript(): Promise<string> {
  const built = await build({
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: { write: false, rolldownOptions: { input: SCRIPT, output: { format: "iife" } } },
  });
  const [chunk] = [built].flat().flatMap((each) => ("output" in each ? each.output : []));

  if (chunk?.type !== "chunk") throw new Error("The script of the diagram page was not built.");

  return chunk.code;
}

const inline = (script: string): string =>
  script.replaceAll(/<(?=\/script|!--)/giu, String.raw`\x3C`);

const hashOf = (script: string): string =>
  `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

async function pageSource(): Promise<string> {
  const scripts = [readFileSync(LIBRARY, "utf8"), await ownScript()].map((script) =>
    inline(script),
  );

  return [
    "<!doctype html>",
    `<!--\n${readFileSync(LICENSE, "utf8")}\n-->`,
    '<html lang="en">',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="script-src ${scripts.map((script) => hashOf(script)).join(" ")}">`,
    "<title>Diagram</title>",
    `<style>${STYLE}</style>`,
    "<body>",
    ...scripts.map((script) => `<script>${script}</script>`),
    "",
  ].join("\n");
}

async function servePage(response: ServerResponse): Promise<void> {
  const source = await pageSource();

  response.writeHead(200, { ...DIAGRAM_HEADERS, "Content-Type": "text/html; charset=utf-8" });
  response.end(source);
}

export function diagramPagePlugin(): Plugin {
  return {
    name: "threadsift-diagram-page",
    applyToEnvironment: ({ name }) => name === "client",
    async generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: `${DIAGRAM_PATH.slice(1)}.html`,
        source: await pageSource(),
      });
    },
    configureServer({ middlewares }) {
      middlewares.use(DIAGRAM_PATH, (_request, response) => {
        servePage(response).catch((error: unknown) => {
          response.destroy(error instanceof Error ? error : undefined);
        });
      });
    },
  };
}
