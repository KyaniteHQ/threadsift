import { once } from "node:events";
import type { Server } from "node:http";

import { startHttpServer } from "agentation-mcp";
import { z } from "zod";

import { errnoCodeOf, readOrAssume } from "../../src/core/kernel/failure-log.ts";
import type { Stoppable } from "./stop-deadline.ts";

const NOTE_PORT = 4747;

const WATCH_MS = 5000;

const HEALTH_MS = 2000;

export const NOTE_ADDRESS = `http://127.0.0.1:${String(NOTE_PORT)}`;

const HealthSchema = z.object({ status: z.literal("ok"), mode: z.string() });

async function answersAsNoteServer(): Promise<boolean> {
  try {
    const response = await fetch(`${NOTE_ADDRESS}/health`, {
      signal: AbortSignal.timeout(HEALTH_MS),
    });

    return response.ok && HealthSchema.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}

async function serveUnlessServed(): Promise<Server | undefined> {
  if (await answersAsNoteServer()) return undefined;

  const server = startHttpServer(NOTE_PORT, undefined, { host: "127.0.0.1" });

  try {
    await once(server, "listening");

    return server;
  } catch (cause) {
    if (errnoCodeOf(cause) !== "EADDRINUSE") throw cause;

    if (await answersAsNoteServer()) return undefined;

    throw new Error(
      `Port ${String(NOTE_PORT)} is held by a process that does not answer as an Agentation server.`,
      { cause },
    );
  }
}

export async function startNoteServer(): Promise<Stoppable> {
  let own = await serveUnlessServed();
  let taking: Promise<void> | undefined;

  const watch = setInterval(() => {
    if (own !== undefined || taking !== undefined) return;

    taking = (async () => {
      own = await readOrAssume(
        undefined,
        { event: "ui-notes-takeover-failed", fields: {} },
        serveUnlessServed,
      );
      taking = undefined;
    })();
  }, WATCH_MS);

  return {
    stop: async () => {
      clearInterval(watch);
      await taking;

      const server = own;

      if (server === undefined) return;

      await new Promise<void>((stopped) => {
        server.close(() => {
          stopped();
        });
        server.closeAllConnections();
      });
    },
  };
}
