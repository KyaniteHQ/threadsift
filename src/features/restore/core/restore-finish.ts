import { and, eq, isNull, not, notExists, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import {
  OPEN_AT_EXPORT,
  QUEUED_DIGESTS,
  RESTORE_SEQUENCE_WRITE_LIMIT,
  UNFINISHED_FETCHES,
  UNIDENTIFIED_OPEN,
} from "../../../core/contract/restore-contract.ts";
import { supersededTasks } from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { requeuedDigests } from "../../../core/kernel/digest-sweep.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import {
  NEW_DATABASE_IDENTITY,
  databaseIdentity,
  hasSubject,
  items,
  proposals,
  restoreRuns,
} from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import type { Manifest } from "../../export/core/export-format.ts";
import { restoredOverviews } from "../../wiki/core/topic-departure.ts";
import { EMBEDDED_JOB_ID } from "./named-files.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit, tallied } from "./restore-unit.ts";

const sqliteSequence = sqliteTable("sqlite_sequence", {
  name: text("name"),
  seq: integer("seq"),
});

function sequenceWrites(db: Database, manifest: Readonly<Manifest>) {
  return Object.entries(manifest.sequences).flatMap(([name, counter]) => {
    if (tableSpec(name)?.autoIncrement !== true) return [];

    const seq = Math.min(counter, RESTORE_SEQUENCE_WRITE_LIMIT);

    return [
      db
        .update(sqliteSequence)
        .set({ seq: sql`max(${sqliteSequence.seq}, ${seq})` })
        .where(eq(sqliteSequence.name, name)),
      db.insert(sqliteSequence).select(
        db
          .select({ name: sql<string>`${name}`.as("name"), seq: sql<number>`${seq}`.as("seq") })
          .from(sql`(select 1)`)
          .where(
            notExists(
              sql`(select 1 from ${sqliteSequence} where ${sqliteSequence.name} = ${name})`,
            ),
          ),
      ),
    ];
  });
}

function jobKeyWrites(db: Database) {
  return [
    db
      .update(sqliteSequence)
      .set({ seq: sql`max(${sqliteSequence.seq}, ${EMBEDDED_JOB_ID})` })
      .where(eq(sqliteSequence.name, "jobs")),
    db.insert(sqliteSequence).select(
      db
        .select({
          name: sql<string>`'jobs'`.as("name"),
          seq: sql<number>`${EMBEDDED_JOB_ID}`.as("seq"),
        })
        .from(sql`(select 1)`)
        .where(
          sql`${EMBEDDED_JOB_ID} > 0 and not exists (select 1 from ${sqliteSequence} where ${sqliteSequence.name} = 'jobs')`,
        ),
    ),
  ];
}

function proposalsWithoutSubject(db: Database, run: Readonly<RestoreRow>) {
  return [
    db.delete(proposals).where(not(hasSubject())),
    db
      .update(restoreRuns)
      .set({
        restored: tallied("restored", [["proposals", sql`-changes()`]]),
        dropped: tallied("dropped", [["proposals", sql`changes()`]]),
      })
      .where(and(eq(restoreRuns.id, run.id), sql`changes() > 0`)),
  ];
}

function singletonResets(db: Database, manifest: Readonly<Manifest>) {
  return RESTORE_TABLES.flatMap((name) => {
    const spec = tableSpec(name);

    return spec?.singleton === "reset" && (manifest.tables[name]?.rows ?? 0) === 0
      ? [db.delete(spec.table)]
      : [];
  });
}

function unfinishedWrites(db: Database, run: Readonly<RestoreRow>, manifest: Readonly<Manifest>) {
  const listed = manifest.unfinished ?? [];
  const open = manifest.openItems ?? 0;

  const fetches = listed
    .filter(({ operations }) => operations.includes("fetch"))
    .map(({ item }) => item);

  const marked =
    fetches.length === 0
      ? []
      : [
          db
            .update(items)
            .set({ reason: "gave-up" })
            .where(
              and(
                sql`${items.id} in (select value from json_each(${JSON.stringify(fetches)}))`,
                isNull(items.fetch),
                isNull(items.reason),
              ),
            ),
        ];

  return [
    ...marked,
    db
      .update(restoreRuns)
      .set({
        restored: tallied("restored", [
          [UNFINISHED_FETCHES, marked.length === 0 ? 0 : sql`changes()`],
          [OPEN_AT_EXPORT, open],
          [UNIDENTIFIED_OPEN, Math.max(0, open - listed.length)],
        ]),
      })
      .where(eq(restoreRuns.id, run.id)),
  ];
}

export function finishUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  { manifest }: Readonly<Release>,
): JobOutcome {
  const { db } = ports;

  const after = [
    ...sequenceWrites(db, manifest),
    ...jobKeyWrites(db),
    ...singletonResets(db, manifest),
    ...proposalsWithoutSubject(db, run),
    supersededTasks(db, sql`true`),
    db.update(databaseIdentity).set({ value: NEW_DATABASE_IDENTITY, noOlderOn: null }),
    ...requeuedDigests(db),
    db
      .update(restoreRuns)
      .set({ restored: tallied("restored", [[QUEUED_DIGESTS, sql`changes()`]]) })
      .where(eq(restoreRuns.id, run.id)),
    restoredOverviews(db),
    ...unfinishedWrites(db, run, manifest),
  ];

  return endedUnit(
    db,
    run,
    { state: "done", finishedAt: Date.now(), updatedAt: Date.now() },
    after,
  );
}
