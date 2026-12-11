import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { startHttpServer } from "agentation-mcp";

import { errnoCodeOf } from "../../src/core/kernel/failure-log.ts";
import type { Stoppable } from "./stop-deadline.ts";

const NOTE_PORT = 4747;

export const NOTE_ADDRESS = `http://127.0.0.1:${String(NOTE_PORT)}`;

const SQLITE_BUILD = `PNPM_CONFIG_ALLOW_BUILDS='{"better-sqlite3":true}' pnpm rebuild better-sqlite3`;

const LOAD_SQLITE = 'new (require("better-sqlite3"))(":memory:").close()';

function requireSqlite(): void {
  const cwd = dirname(fileURLToPath(import.meta.resolve("agentation-mcp")));

  try {
    execFileSync(process.execPath, ["-e", LOAD_SQLITE], { cwd, stdio: "pipe" });
  } catch (cause) {
    throw new Error(
      `better-sqlite3 does not load for agentation-mcp, which would keep the notes in memory. Build it once with: ${SQLITE_BUILD}`,
      { cause },
    );
  }
}

export async function startNoteServer(): Promise<Stoppable> {
  requireSqlite();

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
    stop: () =>
      new Promise<void>((stopped) => {
        server.close(() => {
          stopped();
        });
        server.closeAllConnections();
      }),
  };
}
