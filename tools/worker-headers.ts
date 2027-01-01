import type { Plugin } from "vite";

import { DIAGRAM_PATH } from "../src/core/contract/diagram-address.ts";
import {
  DIAGRAM_HEADERS,
  DOCUMENT_HEADERS,
  HASHED_ASSET_HEADERS,
  HTTPS_ONLY_HEADERS,
  NO_INDEX_HEADERS,
} from "../src/http/web-headers.ts";

function rule(path: string, headers: Readonly<Record<string, string>>): string {
  const lines = Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`);

  return [path, ...lines].join("\n");
}

export function workerHeadersPlugin(): Plugin {
  return {
    name: "threadsift-worker-headers",
    applyToEnvironment: ({ name }) => name === "client",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: `${[
          rule("/*", { ...NO_INDEX_HEADERS, ...HTTPS_ONLY_HEADERS }),
          rule("/assets/*", HASHED_ASSET_HEADERS),
          rule("/", DOCUMENT_HEADERS),
          rule(DIAGRAM_PATH, DIAGRAM_HEADERS),
        ].join("\n\n")}\n`,
      });
    },
  };
}
