import { eq, sql } from "drizzle-orm";

import { departingOverview } from "../../features/wiki/core/topic-departure.ts";
import { itemFilesPrefix } from "../contract/file-keys.ts";
import { logFailure } from "../kernel/failure-log.ts";
import { listedKeys } from "../kernel/file-pages.ts";
import type { FileStore } from "../kernel/file-store.ts";
import { enqueueRows, openedRows } from "../kernel/job-rows.ts";
import { wokenBotWaits } from "../kernel/job-waiting.ts";
import type { Ports } from "../kernel/ports.ts";
import { items } from "../kernel/schema.ts";
import { STALE } from "../kernel/vault-stale.ts";

async function deleteFilesQuietly(files: FileStore, itemId: number): Promise<void> {
  try {
    const keys = await listedKeys(files, itemFilesPrefix(itemId));

    if (keys.length > 0) await files.delete(keys);
  } catch (error) {
    logFailure("item-files-not-deleted", { itemId }, error);
  }
}

export async function deleteItem(
  ports: Readonly<Pick<Ports, "db" | "files" | "jobs">>,
  id: number,
): Promise<boolean> {
  const { db, files } = ports;
  const departure = departingOverview(db, id, sql`null`);
  const results = await db.batch([
    ...departure,
    ...STALE.itemDeleted(db, id),
    wokenBotWaits(db, {
      moved: { kind: "library" },
      now: Date.now(),
      when: sql`exists (select 1 from ${items} where ${items.id} = ${id})`,
    }),
    db.delete(items).where(eq(items.id, id)).returning({ id: items.id }),
  ] as const);

  const deleted = results.at(-1);
  if (!Array.isArray(deleted) || deleted.length === 0) return false;

  await enqueueRows(ports, openedRows(results, departure.length - 1, 1));
  await deleteFilesQuietly(files, id);

  return true;
}
