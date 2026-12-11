import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { createServer } from "vite";
import type { Plugin, ProxyOptions, ViteDevServer } from "vite";

import type { UiNotesConfig } from "../../web/src/ui-notes.tsx";
import { NOTE_ADDRESS } from "./note-server.ts";
import type { Stoppable } from "./stop-deadline.ts";

export const APP_PORT = 5174;

const NOTES_PATH = "/__ui-notes";

const ENTRY = "/src/ui-notes.tsx";

function uiNotesEntry(config: Readonly<UiNotesConfig>): Plugin {
  const script = `import { mountUiNotes } from ${JSON.stringify(ENTRY)};
mountUiNotes(${JSON.stringify(config).replaceAll("<", String.raw`\u003c`)});`;

  return {
    name: "ui-notes-entry",
    apply: "serve",
    transformIndexHtml: () => [
      { tag: "script", attrs: { type: "module" }, children: script, injectTo: "body" },
    ],
  };
}

function instanceProxy(base: string, cookie: string): ProxyOptions {
  return {
    target: base,
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on("proxyReq", (request) => {
        request.setHeader("cookie", cookie);
        request.setHeader("origin", base);
      });
    },
  };
}

async function withoutExitHook(create: () => Promise<ViteDevServer>): Promise<ViteDevServer> {
  const inherited = new Set(process.listeners("SIGTERM"));
  const server = await create();

  for (const listener of process.listeners("SIGTERM")) {
    if (!inherited.has(listener)) {
      process.off("SIGTERM", listener);
      process.stdin.off("end", listener);
    }
  }

  return server;
}

export async function startDevServer(
  root: string,
  instance: { readonly base: string; readonly cookie: string },
  allowedHost: string,
  closed: ReadonlyArray<string>,
): Promise<Stoppable> {
  const server = await withoutExitHook(() =>
    createServer({
      configFile: join(root, "vite.config.ts"),
      root: join(root, "web"),
      plugins: [uiNotesEntry({ endpoint: NOTES_PATH, run: randomUUID(), closed })],
      server: {
        host: "127.0.0.1",
        port: APP_PORT,
        strictPort: true,
        allowedHosts: [allowedHost],
        proxy: {
          "/api": instanceProxy(instance.base, instance.cookie),
          "/share": instanceProxy(instance.base, instance.cookie),
          [NOTES_PATH]: {
            target: NOTE_ADDRESS,
            changeOrigin: true,
            rewrite: (path) => path.slice(NOTES_PATH.length),
            configure: (proxy) => {
              proxy.on("proxyReq", (request) => {
                request.removeHeader("origin");
              });
            },
          },
        },
      },
    }),
  );

  await server.listen();

  return { stop: () => server.close() };
}
