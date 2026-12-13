import { and, desc, eq, lt, notInArray, sql } from "drizzle-orm";

import { restoreFilesPrefix } from "../../../core/contract/file-keys.ts";
import {
  CountsSchema,
  KEPT_HIGHLIGHTS,
  MISSING_FILES,
  MISSING_TOPIC_LINKS,
  missingTopicTally,
  OPEN_RECORDED,
  OPEN_UNRECORDED,
  QUEUED_DIGESTS,
  RESTORED_FILES,
  CopyPhaseSchema,
  RESTORE_PARTS_KEEP_MS,
  RESTORE_SETTLE_MS,
} from "../../../core/contract/restore-contract.ts";
import type { RestoreStatus } from "../../../core/contract/restore-contract.ts";
import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { rowWithHighestId, rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { listedKeys } from "../../../core/kernel/file-pages.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import {
  NEWEST_RESTORE,
  RESUMABLE_RESTORE,
  cancelling,
  holding,
  undoFailed,
} from "../../../core/kernel/restore-hold.ts";
import {
  RENAMED_TALLY,
  UninitializedDatabase,
  databaseIdentity,
  restoreRuns,
  scheduledRuns,
} from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { SWEEP_TASK } from "../../../core/kernel/sweep-claim.ts";

const PART_NAME = /\/part-(?<part>[1-9][0-9]{0,9})$/u;

export const EMPTY_LIBRARY = sql.join(
  Object.keys(BACKUP_TABLES)
    .filter((table) => backupTable(table).mustBeEmpty === true)
    .map((table) => sql`not exists (select 1 from ${sql.identifier(table)})`),
  sql` and `,
);

export async function libraryIsEmpty(db: Database): Promise<boolean> {
  const [found] = await db.select({ empty: sql<number>`${EMPTY_LIBRARY}` }).from(sql`(select 1)`);

  return found?.empty === 1;
}

export async function isNewestRestore(db: Database, id: number): Promise<boolean> {
  return (await rowWithHighestId(db, restoreRuns))?.id === id;
}

export function restoreById(db: Database, id: number): Promise<RestoreRow | null> {
  return rowById(db, restoreRuns, id);
}

async function receivedParts(
  files: Pick<FileStore, "list">,
  id: number,
): Promise<ReadonlyArray<number>> {
  const keys = await listedKeys(files, restoreFilesPrefix(id));

  return keys.flatMap((key) => {
    const part = PART_NAME.exec(key)?.groups?.["part"];

    return part === undefined ? [] : [Number(part)];
  });
}

const SWEEP_CLAIMED_AT = sql`coalesce((select ${scheduledRuns.lastRunAt} from ${scheduledRuns} where ${scheduledRuns.task} = ${SWEEP_TASK}), 0)`;

export const KEPT_FOR_RESUME = sql`${RESUMABLE_RESTORE} and ${NEWEST_RESTORE} and ${restoreRuns.updatedAt} >= ${SWEEP_CLAIMED_AT} - ${RESTORE_PARTS_KEEP_MS}`;

export async function keepsEveryPart(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<Pick<RestoreRow, "id" | "parts">>,
): Promise<boolean> {
  const kept = await db
    .select({ id: restoreRuns.id })
    .from(restoreRuns)
    .where(and(eq(restoreRuns.id, run.id), KEPT_FOR_RESUME));

  return kept.length > 0 && (await holdsEveryPart(files, run));
}

export async function holdsEveryPart(
  files: Pick<FileStore, "list">,
  { id, parts }: Readonly<Pick<RestoreRow, "id" | "parts">>,
): Promise<boolean> {
  const received = new Set(await receivedParts(files, id));

  return Array.from({ length: parts }, (_, at) => at + 1).every((part) => received.has(part));
}

function countsOf(run: Readonly<RestoreRow>) {
  const {
    [QUEUED_DIGESTS]: queuedDigests = 0,
    [OPEN_RECORDED]: recorded,
    [OPEN_UNRECORDED]: unrecorded = 0,
    [RESTORED_FILES]: files = 0,
    [missingTopicTally("items")]: items = 0,
    [missingTopicTally("log_entries")]: logEntries = 0,
    [RENAMED_TALLY]: _renamed,
    ...restored
  } = CountsSchema.parse(JSON.parse(run.restored));

  const {
    [MISSING_TOPIC_LINKS]: unclassified = 0,
    [MISSING_FILES]: missingFiles = 0,
    [KEPT_HIGHLIGHTS]: keptHighlights = 0,
    ...dropped
  } = CountsSchema.parse(JSON.parse(run.dropped));

  return {
    counts: {
      restored,
      dropped,
      files,
      missingFiles,
      keptHighlights,
      queuedDigests,
      topicRows:
        unclassified === 0
          ? ({ kind: "counted", items, logEntries } as const)
          : ({ kind: "combined", count: unclassified + items + logEntries } as const),
    },
    unfinished:
      recorded === undefined
        ? ({ kind: "unrecorded", items: unrecorded } as const)
        : ({ kind: "recorded", items: recorded } as const),
  };
}

type StatusPorts = Pick<JobPorts, "db" | "files">;

type LibraryState = Readonly<{ libraryEmpty: boolean; database: string }>;

async function newestWithLibrary(
  db: Database,
): Promise<readonly [run: RestoreRow | null, library: LibraryState]> {
  const [[found], [run]] = await db.batch([
    db
      .select({ empty: sql<number>`${EMPTY_LIBRARY}`, database: databaseIdentity.value })
      .from(databaseIdentity)
      .where(eq(databaseIdentity.id, 1)),
    db.select().from(restoreRuns).orderBy(desc(restoreRuns.id)).limit(1),
  ]);

  if (found === undefined) throw new UninitializedDatabase("database_identity");

  return [run ?? null, { libraryEmpty: found.empty === 1, database: found.database }];
}

async function uploadingStatus(
  { files }: Pick<StatusPorts, "files">,
  run: Readonly<RestoreRow>,
  library: LibraryState,
): Promise<RestoreStatus> {
  const { id } = run;

  return {
    state: "uploading",
    ...library,
    id,
    bytes: run.bytes,
    parts: run.parts,
    partBytes: run.partBytes,
    received: (await receivedParts(files, id)).toSorted((left, right) => left - right),
  };
}

async function failedStatus(
  ports: Pick<StatusPorts, "db" | "files">,
  run: Readonly<RestoreRow>,
  library: LibraryState,
): Promise<RestoreStatus> {
  const { id } = run;

  if (run.failure === null) throw new Error(`Restore ${String(id)} failed with no reason`);

  return {
    state: "failed",
    ...library,
    id,
    failure: run.failure,
    holdsLibrary: holding(run),
    resumable: await keepsEveryPart(ports, run),
    cancelFailed: undoFailed(run),
  };
}

export async function olderFilesAt(db: Database, id: number): Promise<number | null> {
  const [older] = await db
    .select({ at: sql<number | null>`max(${restoreRuns.updatedAt})` })
    .from(restoreRuns)
    .where(
      and(lt(restoreRuns.id, id), notInArray(restoreRuns.phase, ["upload", "check", "tables"])),
    );

  return older?.at ?? null;
}

export function waitAfter(olderAt: number | null) {
  if (olderAt === null) return null;

  const now = Date.now();
  const until = Math.min(olderAt, now) + RESTORE_SETTLE_MS;
  return until > now ? { until, minutesLeft: Math.ceil((until - now) / MINUTE_MS) } : null;
}

export async function fileWait(db: Database, id: number) {
  return waitAfter(await olderFilesAt(db, id));
}

export async function restoreStatus(ports: StatusPorts): Promise<RestoreStatus> {
  const [run, library] = await newestWithLibrary(ports.db);

  if (run === null) return { state: "none", ...library };

  const { id } = run;

  switch (run.state) {
    case "uploading":
      return uploadingStatus(ports, run, library);
    case "running": {
      if (cancelling(run)) return { state: "cancelling", ...library, id };

      const phase = CopyPhaseSchema.parse(run.phase);

      const wait = phase === "files" ? await fileWait(ports.db, id) : null;

      const { counts } = countsOf(run);

      return { state: "running", ...library, id, phase, fileWait: wait, ...counts };
    }

    case "done": {
      if (run.finishedAt === null) {
        throw new Error(`Restore ${String(id)} is done with no end time`);
      }

      const { counts, unfinished } = countsOf(run);

      return {
        state: "done",
        ...library,
        id,
        finishedAt: run.finishedAt,
        ...counts,
        unfinished,
      };
    }

    case "failed":
      return failedStatus(ports, run, library);

    case "cancelled":
      return { state: "cancelled", ...library, id };

    default:
      return run.state satisfies never;
  }
}
