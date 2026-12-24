import { and, desc, eq, sql } from "drizzle-orm";

import {
  CountsSchema,
  KEPT_HIGHLIGHTS,
  MISSING_FILES,
  OPEN_RECORDED,
  QUEUED_DIGESTS,
  RESTORED_FILES,
  COPY_RESTORE_PHASES,
  generationPhase,
  FinishedAtSchema,
  RESTORE_PARTS_KEEP_MS,
  RestoreRefusalSchema,
} from "../../../core/contract/restore-contract.ts";
import type { RestoreStatus, RunningPhase } from "../../../core/contract/restore-contract.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { rowWithHighestId, rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { NEWEST_RESTORE, RESUMABLE_RESTORE } from "../../../core/kernel/restore-hold.ts";
import {
  RENAMED_TALLY,
  UninitializedDatabase,
  databaseIdentity,
  restoreRuns,
  scheduledRuns,
} from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { SWEEP_TASK } from "../../../core/kernel/sweep-claim.ts";
import { receivedParts } from "./restore-manifest.ts";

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

export function startedByOlderVersion({
  state,
  partManifest,
}: Readonly<Pick<RestoreRow, "state" | "partManifest">>): boolean {
  return (
    partManifest === null &&
    (state === "uploading" ||
      state === "running" ||
      state === "paused" ||
      state === "cancel-failed")
  );
}

const SWEEP_CLAIMED_AT = sql`coalesce((select ${scheduledRuns.lastRunAt} from ${scheduledRuns} where ${scheduledRuns.task} = ${SWEEP_TASK}), 0)`;

export const KEPT_FOR_RESUME = sql`${restoreRuns.partsReleased} = 0 and ${RESUMABLE_RESTORE} and ${NEWEST_RESTORE} and ${restoreRuns.updatedAt} >= ${SWEEP_CLAIMED_AT} - ${RESTORE_PARTS_KEEP_MS}`;

export async function keepsEveryPart(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<Pick<RestoreRow, "id" | "parts" | "partManifest">>,
): Promise<boolean> {
  const kept = await db
    .select({ id: restoreRuns.id })
    .from(restoreRuns)
    .where(and(eq(restoreRuns.id, run.id), KEPT_FOR_RESUME));

  return kept.length > 0 && (await holdsEveryPart(files, run));
}

export async function holdsEveryPart(
  files: Pick<FileStore, "list">,
  run: Readonly<Pick<RestoreRow, "id" | "parts" | "partManifest">>,
): Promise<boolean> {
  const received = new Set(await receivedParts(files, run));

  return Array.from({ length: run.parts }, (_, at) => at + 1).every((part) => received.has(part));
}

function countsOf(run: Readonly<RestoreRow>) {
  const {
    [QUEUED_DIGESTS]: queuedDigests = 0,
    [OPEN_RECORDED]: unfinished = 0,
    [RESTORED_FILES]: files = 0,
    [RENAMED_TALLY]: _renamed,
    ...restored
  } = CountsSchema.parse(JSON.parse(run.restored));

  const {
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
    },
    unfinished,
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
    received: (await receivedParts(files, run)).toSorted((left, right) => left - right),
  };
}

export function copyPhase(phase: string): RunningPhase {
  const match = COPY_RESTORE_PHASES.find((name) => phase === generationPhase(name));

  if (match === undefined) throw new Error("The Restore phase is not a copy phase");

  return match;
}

function runningStatus(run: Readonly<RestoreRow>, library: LibraryState): RestoreStatus {
  return {
    state: "running",
    ...library,
    id: run.id,
    phase: copyPhase(run.phase),
    ...countsOf(run).counts,
  };
}

function doneStatus(run: Readonly<RestoreRow>, library: LibraryState): RestoreStatus {
  const { counts, unfinished } = countsOf(run);

  return {
    state: "done",
    ...library,
    id: run.id,
    finishedAt: FinishedAtSchema.parse(run.finishedAt),
    ...counts,
    unfinished,
  };
}

export async function restoreStatus(ports: StatusPorts): Promise<RestoreStatus> {
  const [run, library] = await newestWithLibrary(ports.db);

  if (run === null) return { state: "none", ...library };

  const { id } = run;

  if (startedByOlderVersion(run)) return { state: "older-version", ...library, id };

  switch (run.state) {
    case "uploading":
      return uploadingStatus(ports, run, library);
    case "running":
      return runningStatus(run, library);
    case "paused":
      return { state: "paused", ...library, id, resumable: await keepsEveryPart(ports, run) };
    case "cancelling":
      return { state: "cancelling", ...library, id };
    case "cancel-failed":
      return { state: "cancel-failed", ...library, id };
    case "failed":
      return {
        state: "failed",
        ...library,
        id,
        failure: RestoreRefusalSchema.parse(run.failure),
        holdsLibrary: run.wrote,
      };
    case "done":
      return doneStatus(run, library);
    case "cancelled":
      return { state: "cancelled", ...library, id };
    default:
      return run.state satisfies never;
  }
}
