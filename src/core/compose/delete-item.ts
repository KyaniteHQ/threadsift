import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { departedJobRows, departingOverview } from "../../features/wiki/core/topic-departure.ts";
import { guardedResults } from "../kernel/guards.ts";
import { enqueueRows } from "../kernel/job-rows.ts";
import { wokenBotWaits } from "../kernel/job-waiting.ts";
import { LIBRARY_CHANGED, showsLibrary } from "../kernel/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../kernel/library-identity.ts";
import type { Ports } from "../kernel/ports.ts";
import { items } from "../kernel/schema.ts";
import { STALE } from "../kernel/vault-stale.ts";

export async function deletedWhile(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  condition: Readonly<SQLWrapper>,
): Promise<boolean | null> {
  const { db } = ports;
  const departure = departingOverview(db, id, sql`null`);
  const results = await guardedResults(db, condition, [
    ...departure,
    ...STALE.itemDeleted(db, id),
    wokenBotWaits(db, {
      moved: { kind: "library" },
      now: Date.now(),
      when: sql`exists (select 1 from ${items} where ${items.id} = ${id})`,
    }),
    db.delete(items).where(eq(items.id, id)).returning({ id: items.id }),
  ]);

  if (results === null) return null;

  const deleted = results.at(-1);
  if (!Array.isArray(deleted) || deleted.length === 0) return false;

  await enqueueRows(ports, departedJobRows(results, departure));

  return true;
}

export async function deleteItem(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
): Promise<boolean | LibraryChanged> {
  return (await deletedWhile(ports, id, showsLibrary(shown))) ?? LIBRARY_CHANGED;
}
