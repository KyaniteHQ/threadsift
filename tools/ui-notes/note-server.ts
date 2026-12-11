import { once } from "node:events";

import { startHttpServer } from "agentation-mcp";

import { bestEffort, errnoCodeOf } from "../../src/core/kernel/failure-log.ts";
import { saveClosedIds } from "./closed-notes.ts";

export const NOTE_PORT = 4747;

export const NOTE_ADDRESS = `http://127.0.0.1:${String(NOTE_PORT)}`;

export interface NoteServer {
  readonly stop: () => Promise<void>;
}

export async function startNoteServer(): Promise<NoteServer> {
  process.env["AGENTATION_STORE"] = "memory";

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

  return {
    stop: async () => {
      await bestEffort({ event: "ui-notes-closed-not-saved", fields: {} }, () =>
        saveClosedIds(NOTE_ADDRESS),
      );
      await new Promise<void>((stopped) => {
        server.close(() => {
          stopped();
        });
        server.closeAllConnections();
      });
    },
  };
}
