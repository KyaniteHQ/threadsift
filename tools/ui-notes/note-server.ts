import { once } from "node:events";

import { getStore, startHttpServer } from "agentation-mcp";

import { bestEffort, errnoCodeOf } from "../../src/core/kernel/failure-log.ts";
import { saveClosedIds } from "./note-state.ts";
import type { Stoppable } from "./stop-deadline.ts";

const NOTE_PORT = 4747;

const SAVE_MS = 3000;

export const NOTE_ADDRESS = `http://127.0.0.1:${String(NOTE_PORT)}`;

function selectMemoryStore(): void {
  process.env["AGENTATION_STORE"] = "memory";

  try {
    getStore();
  } finally {
    delete process.env["AGENTATION_STORE"];
  }
}

function save(): Promise<void> {
  return bestEffort({ event: "ui-notes-closed-not-saved", fields: {} }, () =>
    saveClosedIds(NOTE_ADDRESS),
  );
}

function keepClosedIdsSaved(): Stoppable {
  let saving: Promise<void> = Promise.resolve();
  const timer = setInterval(() => {
    saving = saving.then(save);
  }, SAVE_MS);

  return {
    stop: async () => {
      clearInterval(timer);
      await saving;
      await save();
    },
  };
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

  const saver = keepClosedIdsSaved();

  return {
    stop: async () => {
      await saver.stop();
      await new Promise<void>((stopped) => {
        server.close(() => {
          stopped();
        });
        server.closeAllConnections();
      });
    },
  };
}
