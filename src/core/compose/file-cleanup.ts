import { and, eq, exists, or, sql } from "drizzle-orm";

import { madeWhilePaused } from "../../features/item/core/made-picture.ts";
import {
  ITEM_OBJECTS_ROOT,
  ITEM_FILES_ROOT,
  finalKeyOf,
  isSweptKey,
} from "../contract/file-keys.ts";
import type { JobPorts } from "../jobs/job-outcome.ts";
import { JOB_FILE_PREFIXES } from "../jobs/job-rows.ts";
import type { Database } from "../kernel/database.ts";
import type { FileStore } from "../kernel/file-store.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { restoreHoldsLibrary } from "../library-hold/restore-hold.ts";
import { jobIs } from "../schema/job-tables.ts";
import { fileCleaning, jobs } from "../schema/schema.ts";
import { deleteUnreferenced, removeAbandonedObjects } from "../stored-files/file-removal.ts";
import { namedLocation } from "../stored-files/item-file-objects.ts";

const CLEANUP_PAGE_KEYS = 100;

function listed(db: Database, keys: ReadonlyArray<string>) {
  return db
    .select({ key: sql<string>`listed.value` })
    .from(sql`json_each(${JSON.stringify(keys)}) as listed`);
}

async function protectedKeys(
  db: Database,
  keys: ReadonlyArray<string>,
): Promise<ReadonlySet<string>> {
  if (keys.length === 0) return new Set();

  const claimed = exists(
    db
      .select({ one: sql`1` })
      .from(jobs)
      .where(
        and(
          jobIs("running"),
          or(
            ...JOB_FILE_PREFIXES.map(
              (prefix) => sql`substr(listed.value, 1, length(${prefix})) = ${prefix}`,
            ),
          ),
        ),
      ),
  );

  const name = sql`listed.value`;
  const rows = await listed(db, keys).where(
    or(namedLocation(name), claimed, madeWhilePaused(name, Date.now())),
  );

  return new Set(rows.map(({ key }) => key));
}

async function deleteUnclaimed(
  db: Database,
  files: FileStore,
  stray: ReadonlyArray<string>,
): Promise<boolean> {
  if (stray.length === 0) return true;
  if (await restoreHoldsLibrary(db)) return false;

  await deleteUnreferenced({ db, files }, stray);

  return true;
}

export async function cleanFiles({ db, files }: Readonly<Pick<JobPorts, "db" | "files">>) {
  const [saved] = await db.select().from(fileCleaning).where(eq(fileCleaning.id, 1));
  const page = await files.list(ITEM_FILES_ROOT, saved?.cursor ?? null, CLEANUP_PAGE_KEYS);
  const objects = await files.list(
    ITEM_OBJECTS_ROOT,
    saved?.objectCursor ?? null,
    CLEANUP_PAGE_KEYS,
  );
  const owned = page.keys.filter((key) => isSweptKey(finalKeyOf(key)));
  const kept = await protectedKeys(db, [...new Set(owned.map((key) => finalKeyOf(key)))]);
  const stray = owned.filter((key) => !kept.has(finalKeyOf(key)));

  // oxlint-disable-next-line threadsift/listed-file-deletes -- a listing gives only names of the one kind that objects/ holds, and deleteUnreferenced keeps each named object.
  if (!(await deleteUnclaimed(db, files, [...stray, ...objects.keys]))) return;

  const removed = await removeAbandonedObjects(
    { db, files },
    saved?.mappingCursor ?? null,
    CLEANUP_PAGE_KEYS,
  );

  if (removed.kind === "held" || (await restoreHoldsLibrary(db))) return;

  const cursors = {
    cursor: page.cursor,
    objectCursor: objects.cursor,
    mappingCursor: removed.cursor,
  };

  await evenIfOvertaken(
    db
      .insert(fileCleaning)
      .values({ id: 1, ...cursors })
      .onConflictDoUpdate({ target: fileCleaning.id, set: cursors }),
  );
}
