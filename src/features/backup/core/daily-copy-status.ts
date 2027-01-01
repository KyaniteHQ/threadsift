import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { COPY_OVERDUE_MS } from "../../../core/contract/daily-copy-contract.ts";
import type { CopyProblem, DailyCopy } from "../../../core/contract/daily-copy-contract.ts";
import { incompleteFilesOf, tallyOf } from "../../../core/contract/export-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import type { InstanceConfig } from "../../../core/contract/instance-config.ts";
import { isLongAgo } from "../../../core/contract/time-units.ts";
import { EXPORT_ENDED } from "../../../core/export-runs/export-state.ts";
import type { Database, RowsOf } from "../../../core/kernel/database.ts";
import { keptLongEnough } from "../../../core/kernel/sql-expressions.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import { COPY_HOLDS_SOMETHING, hasReplacements, inBucket } from "./daily-copy-rules.ts";
import { namedItems } from "./export-refused-records.ts";
import { zipSize } from "./export-zip.ts";
import { EMPTY_LIBRARY } from "./restore-state.ts";

const PROBLEMS: Readonly<Record<ExportFailure, CopyProblem | null>> = {
  "copy-refused": "refused",
  "copy-not-restorable": "not-restorable",
  "record-refused": "not-restorable",
  "gave-up": "failed",
  "library-busy": "failed",
  "x-post-removed": "failed",
  cancelled: null,
  replaced: null,
};

function newestCopy(db: Database, among: SQL | undefined, which: Readonly<SQL>) {
  return db
    .select()
    .from(exportRuns)
    .where(and(among, which))
    .orderBy(desc(exportRuns.id))
    .limit(1);
}

export function copyReads(db: Database, { dailyCopy }: Readonly<InstanceConfig>, now: number) {
  const set = dailyCopy.kind === "bucket";
  const here = set ? inBucket(dailyCopy) : sql`false`;
  const owedLong = and(
    here,
    eq(exportRuns.copyState, "removing"),
    set ? hasReplacements(dailyCopy) : undefined,
    keptLongEnough(exportRuns.updatedAt, COPY_OVERDUE_MS, now),
  );

  return [
    newestCopy(
      db,
      and(here, COPY_HOLDS_SOMETHING, or(ne(exportRuns.copyLayout, ""), EMPTY_LIBRARY)),
      eq(exportRuns.copyState, "good"),
    ),
    newestCopy(db, here, EXPORT_ENDED),
    db
      .select({
        at: sql<
          number | null
        >`coalesce(max(case when ${exportRuns.failure} is null and ${exportRuns.copyState} <> 'open' and ${COPY_HOLDS_SOMETHING} then ${exportRuns.finishedAt} end), min(${exportRuns.createdAt}))`,
        empty: sql<boolean>`${EMPTY_LIBRARY}`.mapWith(Boolean),
      })
      .from(exportRuns)
      .where(here),
    db.select({ id: exportRuns.id }).from(exportRuns).where(owedLong).limit(1),
  ] as const;
}

type CopyRows = RowsOf<ReturnType<typeof copyReads>>;

type EndedCopy = CopyRows[1][number];

function lacksFilesOnly(ended: Readonly<EndedCopy>): boolean {
  const { refused, stored } = tallyOf(ended);

  return refused.count === 0 && incompleteFilesOf(stored) > 0;
}

function problemOf(ended: Readonly<EndedCopy> | undefined): CopyProblem | null {
  const failure = ended?.failure ?? null;

  if (ended === undefined || failure === null) return null;

  return failure === "copy-not-restorable" && lacksFilesOnly(ended)
    ? "incomplete"
    : PROBLEMS[failure];
}

export function copyStatusOf(
  { dailyCopy }: Readonly<InstanceConfig>,
  [[good], [ended], [stored], undeleted]: CopyRows,
  now: number,
  incompleteItems: Extract<DailyCopy, { state: "set-up" }>["incompleteItems"] = [],
): DailyCopy {
  if (dailyCopy.kind === "none") return { state: "not-set-up", missing: dailyCopy.missing };

  const lastGood =
    good === undefined ? null : { at: good.finishedAt ?? good.createdAt, bytes: zipSize(good) };

  const since = stored?.at ?? null;
  const left = undeleted.length > 0;

  if (stored?.empty === true) {
    return {
      state: "set-up",
      lastGood,
      problem: null,
      incompleteItems: [],
      overdue: false,
      undeleted: left,
    };
  }

  return {
    state: "set-up",
    lastGood,
    problem: problemOf(ended),
    incompleteItems,
    overdue: since !== null && isLongAgo(since, COPY_OVERDUE_MS, now),
    undeleted: left,
  };
}

export async function dailyCopyStatus(
  db: Database,
  config: Readonly<InstanceConfig>,
  now: number,
): Promise<DailyCopy> {
  const rows = await db.batch(copyReads(db, config, now));
  const [, [ended]] = rows;
  const itemIds =
    ended !== undefined && problemOf(ended) === "incomplete" ? tallyOf(ended).stored.itemIds : [];

  return copyStatusOf(config, rows, now, await namedItems(db, itemIds));
}
