import { sql } from "drizzle-orm";

import { ITEM_FILES_ROOT, parseFileKey } from "../../../core/contract/file-keys.ts";
import {
  FilesCursorSchema,
  MISSING_FILES,
  RESTORED_FILES,
  RESTORE_FILE_ENTRIES,
  entering,
} from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { removeUnder } from "../../../core/kernel/file-pages.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import { physicalKey, publication, reserveFiles } from "../../../core/kernel/item-file-objects.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { entriesBytes } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipSource } from "../../export/core/zip-read.ts";
import { NAMED_FILES, repairedMissing } from "./named-files.ts";
import type { Named } from "./named-files.ts";
import { fileWindow } from "./restore-file-window.ts";
import type { StoredFile } from "./restore-file-window.ts";
import type { Release } from "./restore-source.ts";
import { olderFilesAt, waitAfter } from "./restore-state.ts";
import { afterOlderUnits, snapshotted, steppedUnit, tallied } from "./restore-unit.ts";
import type { UnitFence } from "./restore-unit.ts";

function namedAfter(db: Database, after: Readonly<Named>) {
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

async function reservedWindow(
  db: Database,
  run: Readonly<RestoreRow>,
  window: NonNullable<ReturnType<typeof fileWindow>>,
) {
  const rows = await reserveFiles(db, run, [
    ...window.stored.map(({ key }) => ({ key, absent: false })),
    ...window.missing.flatMap(({ key }) =>
      parseFileKey(key) === null ? [] : [{ key, absent: true }],
    ),
  ]);
  const paths = new Map(rows.map((row) => [row.key, physicalKey(row)]));
  const targets = window.stored.map(({ key, entry }) => {
    const target = paths.get(key);

    if (target === undefined) throw new Error("Missing Restore file reservation");

    return { key: target, entry };
  });

  return { rows, targets };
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
  const olderAt = await olderFilesAt(db, run);
  const wait = waitAfter(olderAt);

  if (wait !== null) {
    return { deferredUntil: wait.until, wait: null, countsAttempt: false };
  }

  const after = FilesCursorSchema.parse(JSON.parse(run.cursor));

  if (!run.generationFiles && after.owner === 0 && after.key === "") {
    await afterOlderUnits(olderAt);
    await removeUnder(files, ITEM_FILES_ROOT, () => fence("the cleanup"));
  }

  const window = fileWindow(release.directory, await namedAfter(db, after));

  if (window === null) {
    return steppedUnit(db, run, entering("search", run.generationFiles));
  }

  const set = {
    cursor: JSON.stringify(window.last),
    restored: tallied("restored", [[RESTORED_FILES, window.stored.length]]),
    dropped: tallied("dropped", [[MISSING_FILES, window.missing.length]]),
  };
  const repairs = repairedMissing(db, window.missing);
  const input = { files, source, directory: release.directory };

  if (!run.generationFiles) {
    await putWindow(input, window.stored, fence);
    return steppedUnit(db, run, set, repairs);
  }

  const { rows, targets } = await reservedWindow(db, run, window);
  await putWindow(input, targets, fence);
  const publish = publication(db, run, rows);
  const outcome = {
    ...steppedUnit(db, run, set, [...publish.writes, ...repairs]),
    files: { written: targets.map(({ key }) => key), superseded: [] },
  };

  return snapshotted({ db }, run, outcome, [publish.holds], reservationLost);
}
