import { DatabaseSync } from "node:sqlite";

import { DAY_MS } from "../../src/core/contract/time-units.ts";
import type { Instance } from "./instance.ts";
import type { Ids } from "./seed-types.ts";

const DATABASE_WAIT_MS = 5000;

const SAVED_DAYS_AGO: ReadonlyMap<string, number> = new Map([
  ["code", 90],
  ["four-bay", 0],
  ["ups", 0],
  ["wal", 0],
  ["backups", 1],
  ["keebs", 1],
  ["hyphens", 2],
  ["local-first", 2],
  ["stabilizers", 3],
  ["vacuum", 5],
  ["margins", 6],
  ["versions", 40],
  ["log", 75],
]);

export const PASTE_ORDER: ReadonlyArray<string> = [...SAVED_DAYS_AGO.keys()].toReversed();

export function saveEarlier({ databaseFile }: Readonly<Instance>, ids: Ids): void {
  const database = new DatabaseSync(databaseFile, { timeout: DATABASE_WAIT_MS });

  try {
    const move = database.prepare("update items set saved_at = saved_at - ? where id = ?");

    for (const [key, days] of SAVED_DAYS_AGO) move.run(days * DAY_MS, ids[key] ?? null);
  } finally {
    database.close();
  }
}
