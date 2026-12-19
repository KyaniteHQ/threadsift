import type { Server } from "node:http";

import { serve } from "@hono/node-server";

import { report } from "../../core/kernel/failure-log.ts";
import { NO_INDEX_HEADERS } from "../../http/web-headers.ts";

const KEEP_ALIVE_TIMEOUT_MS = 65_000;

const CONTAINER_STOP_GRACE_MS = 10_000;

export const STOP_MARGIN_MS = 1000;

export const STOP_BUDGET_MS = CONTAINER_STOP_GRACE_MS - STOP_MARGIN_MS;

type FetchCallback = Parameters<typeof serve>[0]["fetch"];

export function serveContainer(
  fetch: FetchCallback,
  { port, host }: Readonly<{ port: number; host: string | undefined }>,
): Server {
  const options = { fetch, port, serverOptions: { keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS } };
  const server = serve(host === undefined ? options : { ...options, hostname: host }, (info) => {
    report("http-listening", { address: info.address, port: info.port });
  });

  if (!("closeAllConnections" in server)) {
    throw new Error("The container requires an HTTP/1 server");
  }

  server.prependListener("request", (_request, response) => {
    for (const [name, value] of Object.entries(NO_INDEX_HEADERS)) response.setHeader(name, value);

    response.once("finish", () => {
      if (!server.listening) server.closeIdleConnections();
    });
  });

  return server;
}
