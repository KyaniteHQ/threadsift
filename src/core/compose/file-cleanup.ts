import { and, eq, exists, or, sql } from "drizzle-orm";

import {
  ITEM_OBJECTS_ROOT,
  ITEM_FILES_ROOT,
  finalKeyOf,
  isSweptKey,
} from "../contract/file-keys.ts";
import type { Database } from "../kernel/database.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import type { FileStore } from "../kernel/file-store.ts";
import {
  abandonedObjects,
  namedLocation,
  physicalKey,
  retireObjects,
  unreferenced,
} from "../kernel/item-file-objects.ts";
import type { JobPorts } from "../kernel/job-outcome.ts";
import { ATTEMPT_FILES } from "../kernel/job-rows.ts";
import { jobIs } from "../kernel/job-tables.ts";
import { restoreHoldsLibrary } from "../kernel/restore-hold.ts";
import { fileCleaning, jobs } from "../kernel/schema.ts";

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
  const claimed = exists(
    db
      .select({ one: sql`1` })
      .from(jobs)
      .where(
        and(
          jobIs("running"),
          or(
            sql`${ATTEMPT_FILES.postText} = listed.value`,
            sql`substr(listed.value, 1, length(${ATTEMPT_FILES.imagePrefix})) = ${ATTEMPT_FILES.imagePrefix}`,
          ),
        ),
      ),
  );

  const rows = await listed(db, keys).where(or(namedLocation(sql`listed.value`), claimed));

  return new Set(rows.map(({ key }) => key));
}

async function deleteUnclaimed(
  db: Database,
  files: FileStore,
  stray: ReadonlyArray<string>,
): Promise<boolean> {
  if (stray.length === 0) return true;
  if (await restoreHoldsLibrary(db)) return false;

  const doomed = await unreferenced(db, stray);

  if (doomed.length > 0) await files.delete(doomed);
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
  const keys = page.keys;
  const owned = keys.filter((key) => isSweptKey(finalKeyOf(key)));
  const kept = await protectedKeys(db, [...new Set(owned.map((key) => finalKeyOf(key)))]);
  const stray = owned.filter((key) => !kept.has(finalKeyOf(key)));

  if (!(await deleteUnclaimed(db, files, [...stray, ...objects.keys]))) return;
  const mappings = await abandonedObjects(db, saved?.mappingCursor ?? null, CLEANUP_PAGE_KEYS);
  if (mappings === null) return;
  const { rows: abandoned, cursor: mappingCursor } = mappings;
  if (abandoned.length > 0) {
    const keysToDelete = abandoned.filter((row) => !row.absent).map((row) => physicalKey(row));
    if (keysToDelete.length > 0) await files.delete(keysToDelete);
    await retireObjects(db, abandoned);
  }

  if (await restoreHoldsLibrary(db)) return;

  await db
    .insert(fileCleaning)
    .values({ id: 1, cursor: page.cursor, objectCursor: objects.cursor, mappingCursor })
    .onConflictDoUpdate({
      target: fileCleaning.id,
      set: { cursor: page.cursor, objectCursor: objects.cursor, mappingCursor },
    });
}

export async function deleteQuietly(ports: JobPorts, keys: ReadonlyArray<string>): Promise<void> {
  if (keys.length === 0) return;

  await bestEffort({ event: "file-not-deleted", fields: { keys: keys.length } }, async () => {
    const doomed = await unreferenced(ports.db, keys);
    if (doomed.length > 0) await ports.files.delete(doomed);
  });
}
