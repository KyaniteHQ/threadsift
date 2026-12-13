import { sql } from "drizzle-orm";

import { ITEM_FILES_ROOT } from "../../../core/contract/file-keys.ts";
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
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { entriesBytes } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipSource } from "../../export/core/zip-read.ts";
import { NAMED_FILES, clearedPostTexts } from "./named-files.ts";
import type { Named } from "./named-files.ts";
import { fileWindow } from "./restore-file-window.ts";
import type { StoredFile } from "./restore-file-window.ts";
import type { Release } from "./restore-source.ts";
import { olderFilesAt, waitAfter } from "./restore-state.ts";
import { afterOlderUnits, steppedUnit, tallied } from "./restore-unit.ts";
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

export async function filesUnit(
  { db, files }: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  fence: UnitFence,
): Promise<JobOutcome> {
  const olderAt = await olderFilesAt(db, run.id);
  const wait = waitAfter(olderAt);

  if (wait !== null) {
    return { deferredUntil: wait.until, wait: null, countsAttempt: false };
  }

  const after = FilesCursorSchema.parse(JSON.parse(run.cursor));

  if (after.owner === 0 && after.key === "") {
    await afterOlderUnits(olderAt);
    await removeUnder(files, ITEM_FILES_ROOT, () => fence("the cleanup"));
  }

  const window = await fileWindow(source, release, await namedAfter(db, after));

  if (window === null) {
    return steppedUnit(db, run, entering("search"));
  }

  await putWindow({ files, source, directory: release.directory }, window.stored, fence);

  return steppedUnit(
    db,
    run,
    {
      cursor: JSON.stringify(window.last),
      restored: tallied("restored", [[RESTORED_FILES, window.stored.length]]),
      dropped: tallied("dropped", [[MISSING_FILES, window.missing.length]]),
    },
    clearedPostTexts(db, window.missing),
  );
}
