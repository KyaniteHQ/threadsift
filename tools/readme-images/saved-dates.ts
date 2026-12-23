import { DatabaseSync } from "node:sqlite";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import { DAY_MS } from "../../src/core/contract/time-units.ts";
import type { Instance } from "./instance.ts";
import type { Ids } from "./seed-types.ts";

const DATABASE_WAIT_MS = 5000;

const SAVED_DAYS_AGO: ReadonlyMap<string, number> = new Map([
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

const STARTED = { key: "stabilizers", percent: 35 } as const;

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

export function startedId(ids: Ids): number {
  const id = ids[STARTED.key];
  if (id === undefined) throw new Error("The shelf needs an Item to continue.");

  return id;
}

export async function startReading(
  instance: Readonly<Instance>,
  { id, revision, highlights }: Readonly<Pick<ItemDetail, "id" | "revision" | "highlights">>,
): Promise<void> {
  await instance.send("PUT", `/api/items/${String(id)}/reading-progress`, {
    percent: STARTED.percent,
    database: instance.library,
    revision: highlights.revisions.post,
    itemRevision: revision,
  });
}
