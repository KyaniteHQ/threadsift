import type { BatchItem } from "drizzle-orm/batch";

import { FILE_LIST_LIMIT } from "../contract/file-keys.ts";
import type { Database } from "../kernel/database.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import type { FileStore } from "../kernel/file-store.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import {
  abandonedObjects,
  objectsOfRun,
  physicalKey,
  retireObjects,
  unreferenced,
} from "./item-file-objects.ts";
import type { ObjectRow } from "./item-file-objects.ts";

type RemovalPorts = Readonly<{ db: Database; files: Pick<FileStore, "delete"> }>;

export async function deleteUnreferenced(
  { db, files }: RemovalPorts,
  keys: ReadonlyArray<string>,
): Promise<void> {
  if (keys.length === 0) return;

  const doomed = await unreferenced(db, keys);

  if (doomed.length > 0) await files.delete(doomed);
}

export async function deleteQuietly(
  ports: RemovalPorts,
  keys: ReadonlyArray<string>,
): Promise<void> {
  await bestEffort({ event: "file-not-deleted", fields: { keys: keys.length } }, () =>
    deleteUnreferenced(ports, keys),
  );
}

type StoredObject = ObjectRow & Readonly<{ absent: boolean }>;

async function deleteObjects(
  files: RemovalPorts["files"],
  rows: ReadonlyArray<StoredObject>,
): Promise<void> {
  const keys = rows.flatMap((row) => (row.absent ? [] : [physicalKey(row)]));

  if (keys.length > 0) await files.delete(keys);
}

type Removed = Readonly<{ kind: "held" }> | Readonly<{ kind: "removed"; cursor: string | null }>;

export async function removeAbandonedObjects(
  { db, files }: RemovalPorts,
  after: string | null,
  limit: number,
): Promise<Removed> {
  const page = await abandonedObjects(db, after, limit);

  if (page === null) return { kind: "held" };

  if (page.rows.length > 0) {
    await deleteObjects(files, page.rows);
    await evenIfOvertaken(retireObjects(db, page.rows));
  }

  return { kind: "removed", cursor: page.cursor };
}

export async function removeObjectsOfRun(
  { db, files }: RemovalPorts,
  runId: number,
  beforeDelete: () => Promise<void>,
): Promise<ReadonlyArray<BatchItem<"sqlite">>> {
  const rows = await objectsOfRun(db, runId, FILE_LIST_LIMIT);

  if (rows.length === 0) return [];

  await beforeDelete();
  await deleteObjects(files, rows);

  return [retireObjects(db, rows, runId)];
}
