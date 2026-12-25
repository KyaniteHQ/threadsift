import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { deletedItem } from "../../features/item/core/item-rows.ts";
import { departingOverview } from "../../features/wiki/core/topic-departure.ts";
import { enqueueRows } from "../jobs/job-rows.ts";
import { wokenBotWaits } from "../jobs/job-waiting.ts";
import { resultsOf } from "../kernel/batch-results.ts";
import { guardedResults } from "../kernel/guards.ts";
import type { Ports } from "../kernel/ports.ts";
import { statementsOf } from "../library-hold/change.ts";
import { LIBRARY_CHANGED, showsLibrary } from "../library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../library-hold/library-identity.ts";
import { items } from "../schema/schema.ts";
import { STALE } from "../vault-queue/vault-stale.ts";

export async function deletedWhile(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  condition: Readonly<SQLWrapper>,
): Promise<boolean | null> {
  const { db } = ports;
  const departure = departingOverview(db, id, sql`null`);
  const deleting = deletedItem(db, id);
  const writes = [
    ...statementsOf(departure),
    ...STALE.itemDeleted(db, id),
    wokenBotWaits(db, {
      moved: { kind: "library" },
      now: Date.now(),
      when: sql`exists (select 1 from ${items} where ${items.id} = ${id})`,
    }),
    deleting,
  ];
  const results = await guardedResults(db, condition, writes);

  if (results === null) return null;

  const resultOf = resultsOf(writes, results);
  if (resultOf(deleting).length === 0) return false;

  await enqueueRows(ports, departure.read(resultOf));

  return true;
}

export async function deleteItem(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
): Promise<boolean | LibraryChanged> {
  return (await deletedWhile(ports, id, showsLibrary(shown))) ?? LIBRARY_CHANGED;
}
