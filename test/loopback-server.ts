import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import type { Server, Socket } from "node:net";

import { getRequestListener } from "@hono/node-server";
import { z } from "zod";

export interface Listening {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

const HOST = "127.0.0.1";

function urlOf(server: Server): string {
  const { port } = z.object({ port: z.number() }).parse(server.address());

  return `http://${HOST}:${String(port)}`;
}

export function listening(fetch: Parameters<typeof getRequestListener>[0]): Promise<Listening> {
  return new Promise((resolve) => {
    const answer = getRequestListener(fetch, { hostname: HOST });

    const server = createHttpServer((request, response) => {
      void answer(request, response);
    });

    server.listen(0, HOST, () => {
      resolve({
        url: urlOf(server),
        stop: () =>
          new Promise((done) => {
            server.close(() => {
              done();
            });
            server.closeAllConnections();
          }),
      });
    });
  });
}

interface Silent extends Listening {
  readonly open: () => number;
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

    server.listen(0, HOST, () => {
      resolve({
        url: urlOf(server),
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
