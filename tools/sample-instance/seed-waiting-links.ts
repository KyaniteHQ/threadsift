import { DatabaseSync } from "node:sqlite";

import { HOUR_MS } from "../../src/core/contract/time-units.ts";
import type { WaitingState } from "../../src/core/contract/waiting-contract.ts";
import type { Instance } from "./instance.ts";

const DATABASE_WAIT_MS = 5000;

const LINKS: ReadonlyArray<readonly [url: string, state: WaitingState]> = [
  ["https://quiet-shelf-notes.example/2024/a-rack-in-a-cupboard", "unreached"],
  ["https://homelab-notes.example/guides/moved-without-a-redirect", "not-found"],
  ["https://closed-forum.example/t/backups", "no-host"],
  ["https://github.com/quiet-shelf/private-notes", "not-found"],
];

export function seedWaitingLinks({ databaseFile }: Readonly<Instance>): void {
  const database = new DatabaseSync(databaseFile, { timeout: DATABASE_WAIT_MS });
  const now = Date.now();

  try {
    const add = database.prepare(
      "insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at, next_try_at) values (?, ?, ?, ?, ?, ?)",
    );

    for (const [url, state] of LINKS) {
      const tried = now - HOUR_MS;

      add.run(url, url, state, tried, tried, state === "unreached" ? now + HOUR_MS : null);
    }
  } finally {
    database.close();
  }
}
