import { createServer } from "node:net";
import type { Socket } from "node:net";

import { serve } from "@hono/node-server";
import { z } from "zod";

export interface Listening {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

export function listening(fetch: Parameters<typeof serve>[0]["fetch"]): Promise<Listening> {
  return new Promise((resolve) => {
    const server = serve({ fetch, port: 0, hostname: "127.0.0.1" }, ({ port }) => {
      resolve({
        url: `http://127.0.0.1:${String(port)}`,
        stop: () =>
          new Promise((done) => {
            server.close(() => {
              done();
            });
            if ("closeAllConnections" in server) server.closeAllConnections();
          }),
      });
    });
  });
}

export interface Silent {
  readonly url: string;
  readonly open: () => number;
  readonly stop: () => Promise<void>;
}

export function silent(): Promise<Silent> {
  return new Promise((resolve) => {
    const sockets = new Set<Socket>();

    const server = createServer((socket) => {
      sockets.add(socket);
      socket.resume();
      socket.on("close", () => {
        sockets.delete(socket);
      });
    });

    server.listen(0, "127.0.0.1", () => {
      const { port } = z.object({ port: z.number() }).parse(server.address());

      resolve({
        url: `http://127.0.0.1:${String(port)}`,
        open: () => sockets.size,
        stop: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => {
              done();
            });
          }),
      });
    });
  });
}
