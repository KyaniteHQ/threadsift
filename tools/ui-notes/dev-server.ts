import { once } from "node:events";
import type { IncomingHttpHeaders } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { join } from "node:path";

import { createServer, resolveConfig } from "vite";
import type { Plugin, ProxyOptions, ViteDevServer } from "vite";

import { errnoCodeOf } from "../../src/core/kernel/failure-log.ts";
import { NOTE_ADDRESS } from "./note-server.ts";
import type { Stoppable } from "./stop-deadline.ts";

export const APP_PORT = 5174;

const APP_HOST = "127.0.0.1";

const NOTES_PATH = "/__ui-notes";

const PROXIED_PATHS = ["/api", "/share", NOTES_PATH];

const TOOLBAR_CALLS: ReadonlyArray<readonly [method: string, path: RegExp]> = [
  ["GET", /^\/health$/u],
  ["POST", /^\/sessions$/u],
  ["GET", /^\/sessions\/[\w-]+$/u],
  ["POST", /^\/sessions\/[\w-]+\/annotations$/u],
  ["GET", /^\/sessions\/[\w-]+\/events$/u],
  ["PATCH", /^\/annotations\/[\w-]+$/u],
  ["DELETE", /^\/annotations\/[\w-]+$/u],
];

const SIGN_OUT_PATHS: ReadonlySet<string> = new Set(["/api/logout", "/api/logout/all"]);

const PRIVATE_PATHS = [
  "**/docs/private/**",
  "**/design/prototype/data.json",
  "**/design/prototype/img/**",
];

const ENTRY = "/src/ui-notes.tsx";

function uiNotesEntry(endpoint: string): Plugin {
  const script = `import { mountUiNotes } from ${JSON.stringify(ENTRY)};
mountUiNotes(${JSON.stringify(endpoint).replaceAll("<", String.raw`\u003c`)});`;

  return {
    name: "ui-notes-entry",
    apply: "serve",
    transformIndexHtml: () => [
      { tag: "script", attrs: { type: "module" }, children: script, injectTo: "body" },
    ],
  };
}

function fromOtherOrigin(
  headers: Readonly<Pick<IncomingHttpHeaders, "origin" | "host" | "sec-fetch-site">>,
): boolean {
  const site = headers["sec-fetch-site"];

  return (
    site === "cross-site" ||
    site === "same-site" ||
    (headers.origin !== undefined && URL.parse(headers.origin)?.host !== headers.host)
  );
}

function isToolbarCall(method: string | undefined, path: string): boolean {
  return TOOLBAR_CALLS.some(([allowed, pattern]) => allowed === method && pattern.test(path));
}

function proxyGuard(): Plugin {
  return {
    name: "ui-notes-proxy-guard",
    apply: "serve",
    configureServer: ({ middlewares }) => {
      middlewares.use((request, response, next) => {
        const path = URL.parse(request.url ?? "", "http://launcher")?.pathname ?? "";

        if (!PROXIED_PATHS.some((prefix) => path.startsWith(prefix))) next();
        else if (fromOtherOrigin(request.headers)) {
          response.writeHead(403).end("Request from another origin.");
        } else if (
          path.startsWith(NOTES_PATH) &&
          !isToolbarCall(request.method, path.slice(NOTES_PATH.length))
        ) {
          response.writeHead(403).end("Not a call of the toolbar.");
        } else if (SIGN_OUT_PATHS.has(path.replace(/\/+$/u, ""))) response.writeHead(204).end();
        else next();
      });
    },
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
      proxy.on("proxyRes", (response) => {
        delete response.headers["set-cookie"];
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

async function denied(root: string): Promise<ReadonlyArray<string>> {
  const { server } = await resolveConfig({ configFile: false, root, logLevel: "silent" }, "serve");

  return [...server.fs.deny, ...PRIVATE_PATHS];
}

export async function requireAppPort(): Promise<void> {
  const probe = createSocketServer();

  try {
    probe.listen(APP_PORT, APP_HOST);
    await once(probe, "listening");
  } catch (cause) {
    if (errnoCodeOf(cause) === "EADDRINUSE") {
      throw new Error(
        `Port ${String(APP_PORT)} is in use. Stop the other UI notes launcher first.`,
        {
          cause,
        },
      );
    }

    throw cause;
  }

  await new Promise<void>((closed) => {
    probe.close(() => {
      closed();
    });
  });
}

export async function startDevServer(
  root: string,
  instance: { readonly base: string; readonly cookie: string },
  allowedHost: string,
): Promise<Stoppable> {
  const deny = [...(await denied(join(root, "web")))];
  const server = await withoutExitHook(() =>
    createServer({
      configFile: join(root, "vite.config.ts"),
      root: join(root, "web"),
      plugins: [uiNotesEntry(NOTES_PATH), proxyGuard()],
      server: {
        host: APP_HOST,
        port: APP_PORT,
        strictPort: true,
        allowedHosts: [allowedHost],
        fs: { deny },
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
