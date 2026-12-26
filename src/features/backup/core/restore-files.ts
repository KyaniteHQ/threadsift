import { sql } from "drizzle-orm";

import { parseFileKey } from "../../../core/contract/file-keys.ts";
import {
  FilesCursorSchema,
  MISSING_FILES,
  RESTORED_FILES,
  RESTORE_FILE_ENTRIES,
  entering,
} from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { restoredFiles } from "../../../core/stored-files/item-file-objects.ts";
import { namedFilesMissing } from "../../item/core/item-rows.ts";
import type { NamedFile } from "../../item/core/item-rows.ts";
import { NAMED_FILES } from "./named-files.ts";
import { fileWindow } from "./restore-file-window.ts";
import type { StoredFile } from "./restore-file-window.ts";
import { tallied } from "./restore-lifecycle.ts";
import type { Release } from "./restore-source.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";
import type { UnitFence } from "./restore-unit.ts";
import { entriesBytes } from "./zip-read.ts";
import type { ZipDirectory, ZipSource } from "./zip-read.ts";

function namedAfter(db: Database, after: Readonly<NamedFile>) {
  return db
    .select({ key: sql<string>`named.key`, owner: sql<number>`named.owner` })
    .from(sql`${NAMED_FILES} as named`)
    .where(sql`(named.owner, named.key) > (${after.owner}, ${after.key})`)
    .orderBy(sql`named.owner, named.key`)
    .limit(RESTORE_FILE_ENTRIES);
}

async function putWindow(
  {
    files,
    source,
    directory,
  }: Readonly<{ files: FileStore; source: ZipSource; directory: ZipDirectory }>,
  stored: ReadonlyArray<StoredFile>,
  fence: UnitFence,
): Promise<void> {
  const keys = new Map(stored.map(({ entry, key }) => [entry.name, key]));
  const read = await entriesBytes(
    source,
    directory,
    stored.map(({ entry }) => entry),
  );

  return read.reduce(
    (previous, { entry, bytes }) =>
      previous.then(async () => {
        const key = keys.get(entry.name);

        if (key === undefined) throw new Error("A read zip entry names no stored file");

        await fence(entry.name);

        return files.put(key, bytes);
      }),
    Promise.resolve(),
  );
}

function reservationLost(): never {
  throw new Error("Restore file reservations changed before publication");
}

export async function filesUnit(
  { db, files }: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  fence: UnitFence,
): Promise<JobOutcome> {
  const after = FilesCursorSchema.parse(JSON.parse(run.cursor));
  const window = fileWindow(release.directory, await namedAfter(db, after));

  if (window === null) {
    return steppedUnit(db, run, entering("search"));
  }

  const progress = {
    cursor: JSON.stringify(window.last),
    restored: tallied("restored", [[RESTORED_FILES, window.stored.length]]),
    dropped: tallied("dropped", [[MISSING_FILES, window.missing.length]]),
  };
  const repairs = namedFilesMissing(db, window.missing);
  const missing = window.missing.flatMap(({ key }) => (parseFileKey(key) === null ? [] : [key]));
  const placed = await restoredFiles(db, run, { stored: window.stored, missing }, (targets) =>
    putWindow({ files, source, directory: release.directory }, targets, fence),
  );
  const outcome = {
    ...steppedUnit(db, run, progress, [...placed.writes, ...repairs]),
    files: { written: placed.written, superseded: [] },
  };

  return snapshotted({ db }, run, outcome, [placed.holds], reservationLost);
}
