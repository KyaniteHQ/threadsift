import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { createServer } from "vite";
import type { ProxyOptions, ViteDevServer } from "vite";
import { z } from "zod";

import { STOP_MS, bounded } from "./bounded.ts";
import { NOTE_ADDRESS } from "./note-server.ts";

export const APP_PORT = 5174;

export const NOTES_PATH = "/__ui-notes";

const StatusSchema = z.object({ Self: z.object({ DNSName: z.string().min(1) }) });

export interface DevServer {
  readonly stop: () => Promise<void>;
}

function tailnetHost(status: string): string {
  return StatusSchema.parse(JSON.parse(status)).Self.DNSName.replace(/\.$/u, "");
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
  closedIds: ReadonlyArray<string>,
): Promise<DevServer> {
  const allowedHost = tailnetHost(
    execFileSync("tailscale", ["status", "--json"], { encoding: "utf8" }),
  );
  const server = await withoutExitHook(() =>
    createServer({
      configFile: join(root, "vite.config.ts"),
      root: join(root, "web"),
      define: {
        "import.meta.env.VITE_UI_NOTES_ENDPOINT": JSON.stringify(NOTES_PATH),
        "import.meta.env.VITE_UI_NOTES_RUN": JSON.stringify(randomUUID()),
        "import.meta.env.VITE_UI_NOTES_CLOSED": JSON.stringify(JSON.stringify(closedIds)),
      },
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

  return { stop: () => bounded(STOP_MS, () => server.close()) };
}
