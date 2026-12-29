import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { overviewsDropped } from "../../features/catalog/core/removed-feature-rows.ts";
import { deletedItem } from "../../features/item/core/item-rows.ts";
import { enqueueRows } from "../jobs/job-rows.ts";
import { wokenBotWaits } from "../jobs/job-waiting.ts";
import { resultsOf } from "../kernel/batch-results.ts";
import { guardedResults } from "../kernel/guards.ts";
import type { Ports } from "../kernel/ports.ts";
import { LIBRARY_CHANGED, showsLibrary } from "../library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../library-hold/library-identity.ts";
import { items, jobs } from "../schema/schema.ts";

export async function deletedWhile(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  condition: Readonly<SQLWrapper>,
): Promise<boolean | null> {
  const { db } = ports;
  const deleting = deletedItem(db, id);
  const woken = wokenBotWaits(db, {
    moved: { kind: "library" },
    now: Date.now(),
    when: sql`exists (select 1 from ${items} where ${items.id} = ${id})`,
  }).returning({ id: jobs.id });
  const writes = [overviewsDropped(db, id), woken, deleting];
  const results = await guardedResults(db, condition, writes);

  if (results === null) return null;

  const resultOf = resultsOf(writes, results);

  await enqueueRows(ports, resultOf(woken));

  return resultOf(deleting).length > 0;
}

export async function deleteItem(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
): Promise<boolean | LibraryChanged> {
  return (await deletedWhile(ports, id, showsLibrary(shown))) ?? LIBRARY_CHANGED;
}
