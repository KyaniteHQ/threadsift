import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { LATE_UPLOAD_MS } from "../contract/daily-copy-contract.ts";
import { ENDED_EXPORT_STATES, NO_TALLY } from "../contract/export-contract.ts";
import type { CopyUpload, ExportFailure } from "../contract/export-contract.ts";
import { closeMatchingJobs } from "../jobs/job-close.ts";
import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { inArray, keptLongEnough } from "../kernel/sql-expressions.ts";
import { exportRuns, libraryChanges } from "../schema/schema.ts";

export const OWN_EXPORT = isNull(exportRuns.copyUrl);

export const DAILY_COPY = isNotNull(exportRuns.copyUrl);

export const EXPORT_ENDED = inArray(exportRuns.state, ENDED_EXPORT_STATES);

export const NEWEST_EXPORT = sql`${exportRuns.id} = (select max(${exportRuns.id}) from ${exportRuns})`;

function failedAs(failure: ExportFailure, now: number) {
  return { state: "failed", failure, finishedAt: now, updatedAt: now } as const;
}

export function retiredExports(db: Database, now: number): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db
      .update(exportRuns)
      .set(failedAs("x-post-removed", now))
      .where(inArray(exportRuns.state, ["ready", "running"])),
    ...closeMatchingJobs(db, { kind: "export" }),
  ];
}

export function retiredExportRuns(db: Database) {
  return db
    .select({ id: exportRuns.id })
    .from(exportRuns)
    .where(and(eq(exportRuns.state, "failed"), eq(exportRuns.failure, "x-post-removed")));
}

type CopyColumns = Pick<typeof exportRuns.$inferInsert, "copyUrl" | "copyLayout" | "copyState">;

function openedRun(db: Database, now: number, copy: Readonly<CopyColumns> = {}) {
  return db
    .insert(exportRuns)
    .values({
      ...copy,
      state: "running",
      createdAt: now,
      updatedAt: now,
      tally: JSON.stringify(NO_TALLY),
      changesFrom: sql`(select coalesce(max(${libraryChanges.seq}), 0) from ${libraryChanges})`,
    })
    .returning({ id: exportRuns.id });
}

export function openedExport(db: Database, now: number) {
  return [
    db
      .update(exportRuns)
      .set(failedAs("replaced", now))
      .where(and(eq(exportRuns.state, "ready"), OWN_EXPORT))
      .returning({ id: exportRuns.id }),
    openedRun(db, now),
  ] as const;
}

export function openedCopy(
  db: Database,
  now: number,
  { url, layout }: Readonly<{ url: string; layout: string }>,
) {
  return openedRun(db, now, { copyUrl: url, copyLayout: layout, copyState: "open" });
}

type Progress = Pick<
  typeof exportRuns.$inferInsert,
  "stream" | "cursor" | "entries" | "dataBytes" | "dirBytes" | "parts"
> & { readonly tally: SQL | string };

export function exportAdvanced(
  db: Database,
  id: number,
  progress: Readonly<Progress>,
  tailBytes: number | null,
) {
  const now = Date.now();
  const advanced = { ...progress, updatedAt: now };

  return db
    .update(exportRuns)
    .set(
      tailBytes === null ? advanced : { ...advanced, state: "ready", finishedAt: now, tailBytes },
    )
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "running")));
}

export function endedExport(db: Database, which: Readonly<SQLWrapper>, reason: ExportFailure) {
  return db
    .update(exportRuns)
    .set(failedAs(reason, Date.now()))
    .where(
      and(
        sql`${which}`,
        or(eq(exportRuns.state, "running"), and(eq(exportRuns.state, "ready"), DAILY_COPY)),
      ),
    );
}

export function copiesNoLongerCurrent(db: Database, when: Readonly<SQLWrapper>) {
  return db
    .update(exportRuns)
    .set({ copyLayout: "" })
    .where(and(DAILY_COPY, sql`${when}`));
}

export function copyUploading(
  db: Database,
  which: Readonly<SQLWrapper>,
  upload: Readonly<CopyUpload>,
) {
  return db
    .update(exportRuns)
    .set({
      tally: sql`json_set(${exportRuns.tally}, '$.upload', json(${JSON.stringify(upload)}))`,
      updatedAt: Date.now(),
    })
    .where(sql`${which}`);
}

export const UPLOAD_ID = sql<string | null>`json_extract(${exportRuns.tally}, '$.upload.id')`;

export function uploadForgotten(
  db: Database,
  { id, uploadId }: Readonly<{ id: number; uploadId: string }>,
  now: number,
) {
  return db
    .update(exportRuns)
    .set({ tally: sql`json_remove(${exportRuns.tally}, '$.upload')` })
    .where(
      and(
        eq(exportRuns.id, id),
        EXPORT_ENDED,
        eq(UPLOAD_ID, uploadId),
        keptLongEnough(exportRuns.updatedAt, LATE_UPLOAD_MS, now),
      ),
    );
}

export function copyStored(db: Database, which: Readonly<SQLWrapper>) {
  return db
    .update(exportRuns)
    .set({ state: "removing", copyState: "good", updatedAt: Date.now() })
    .where(sql`${which}`);
}

export function copiesReplaced(db: Database, which: Readonly<SQLWrapper>, now: number) {
  return db
    .update(exportRuns)
    .set({ copyState: "removing", updatedAt: now })
    .where(and(eq(exportRuns.copyState, "good"), sql`${which}`));
}

export function copyRemoved(db: Database, id: number, now: number) {
  return db
    .update(exportRuns)
    .set({ copyState: "removed" })
    .where(
      and(
        eq(exportRuns.id, id),
        or(
          eq(exportRuns.copyState, "removing"),
          and(
            eq(exportRuns.copyState, "open"),
            keptLongEnough(exportRuns.finishedAt, LATE_UPLOAD_MS, now),
          ),
        ),
      ),
    );
}

export function copyGone(db: Database, id: number) {
  return db
    .update(exportRuns)
    .set({ copyState: "removed" })
    .where(and(eq(exportRuns.id, id), eq(exportRuns.copyState, "good")));
}

export function exportRemoving(db: Database, id: number) {
  return db
    .update(exportRuns)
    .set({ state: "removing", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), inArray(exportRuns.state, ["ready", "failed"])));
}

export function exportFailureDismissed(db: Database, id: number) {
  return evenIfOvertaken(
    db
      .update(exportRuns)
      .set({ failure: "cancelled" })
      .where(and(eq(exportRuns.id, id), OWN_EXPORT, isNotNull(exportRuns.failure))),
  );
}

export function exportExpired(db: Database, id: number) {
  return db
    .update(exportRuns)
    .set({ state: "expired", updatedAt: Date.now() })
    .where(and(eq(exportRuns.id, id), eq(exportRuns.state, "removing")));
}
