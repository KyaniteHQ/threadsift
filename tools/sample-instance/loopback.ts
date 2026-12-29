import type { Server as HttpServer } from "node:http";
import type { Server } from "node:net";

import { z } from "zod";

export const KEEP_ALIVE_MS = 60_000;

const AddressSchema = z.object({ port: z.number().int().positive() });

export function onFreePort<Listener extends Server>(
  create: () => Listener,
): Promise<{ readonly server: Listener; readonly port: number }> {
  return new Promise((resolve, reject) => {
    const server = create();

    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = AddressSchema.safeParse(server.address());

      if (address.success) resolve({ server, port: address.data.port });
      else reject(new Error("The server has no port."));
    });
  });
}

export function stopped(server: HttpServer): Promise<void> {
  server.closeAllConnections();

  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}
