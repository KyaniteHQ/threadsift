import { once } from "node:events";

import { eventBus, getStore, startHttpServer } from "agentation-mcp";
import { z } from "zod";

import { bestEffort, errnoCodeOf } from "../../src/core/kernel/failure-log.ts";
import { addClosedId } from "./note-state.ts";
import type { Stoppable } from "./stop-deadline.ts";

const NOTE_PORT = 4747;

export const NOTE_ADDRESS = `http://127.0.0.1:${String(NOTE_PORT)}`;

function selectMemoryStore(): void {
  process.env["AGENTATION_STORE"] = "memory";

  try {
    getStore();
  } finally {
    delete process.env["AGENTATION_STORE"];
  }
}

const ClosedNoteSchema = z.object({ id: z.string(), status: z.enum(["resolved", "dismissed"]) });

function keepClosedId(event: Readonly<{ type: string; payload: unknown }>): void {
  if (event.type !== "annotation.updated") return;

  const closed = ClosedNoteSchema.safeParse(event.payload);

  if (closed.success) {
    void bestEffort({ event: "ui-notes-closed-not-saved", fields: {} }, () => {
      addClosedId(closed.data.id);

      return Promise.resolve();
    });
  }
}

export async function startNoteServer(): Promise<Stoppable> {
  selectMemoryStore();

  const server = startHttpServer(NOTE_PORT, undefined, { host: "127.0.0.1" });

  try {
    await once(server, "listening");
  } catch (cause) {
    if (errnoCodeOf(cause) === "EADDRINUSE") {
      throw new Error(
        `Port ${String(NOTE_PORT)} is in use. Stop the other UI notes launcher or note server first.`,
        { cause },
      );
    }

    throw cause;
  }

  const unsubscribe = eventBus.subscribe(keepClosedId);

  return {
    stop: async () => {
      unsubscribe();
      await new Promise<void>((stopped) => {
        server.close(() => {
          stopped();
        });
        server.closeAllConnections();
      });
    },
  };
}
