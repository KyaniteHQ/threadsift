import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { RESTORE_PART_BYTES } from "../../../core/contract/limits.ts";
import { RESTORE_PARTS_KEEP_MS, entering } from "../../../core/contract/restore-contract.ts";
import type { RestoreRefusal } from "../../../core/contract/restore-contract.ts";
import { SWEEP_TASK } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { keptLongEnough } from "../../../core/kernel/sql-expressions.ts";
import { NEWEST_RESTORE } from "../../../core/library-hold/restore-hold.ts";
import { listed } from "../../../core/schema/schema-checks.ts";
import { RENAMED_TALLY, restoreRuns, scheduledRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";

type State = RestoreRow["state"];

const STOPPABLE = ["running", "paused", "failed", "cancel-failed"] as const;

const MOVES = {
  start: { from: ["uploading"], to: "running" },
  refuseStart: { from: ["uploading"], to: "failed" },
  cancelUpload: { from: ["uploading"], to: "cancelled" },
  abandonUpload: { from: ["uploading"], to: "cancelled" },
  pause: { from: ["running"], to: "paused" },
  resume: { from: ["paused"], to: "running" },
  finish: { from: ["running"], to: "done" },
  refuse: { from: ["running"], to: "failed" },
  cancelUnwritten: { from: STOPPABLE, to: "cancelled" },
  undo: { from: STOPPABLE, to: "cancelling" },
  undone: { from: ["cancelling"], to: "cancelled" },
  giveUpUndo: { from: ["cancelling"], to: "cancel-failed" },
} as const satisfies Readonly<
  Record<string, { readonly from: ReadonlyArray<State>; readonly to: State }>
>;

type Move = keyof typeof MOVES;

const ENDS: ReadonlySet<State> = new Set(["done", "cancelled"]);

type Columns = typeof restoreRuns.$inferInsert;

type Setting<Names extends keyof Columns> = Readonly<{
  [Column in Names]?: Columns[Column] | SQL;
}>;

export type Tally = "restored" | "dropped";

export type RunProgress = Setting<"phase" | "cursor" | Tally>;

type RunTallies = Setting<Tally>;

type Run = Readonly<Pick<RestoreRow, "id">>;

function movable(move: Move, scope: Readonly<SQLWrapper>): SQL {
  return sql`(${scope}) and ${restoreRuns.state} in (${listed(MOVES[move].from)})`;
}

function awaits(move: Move, scope: Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 from ${restoreRuns} where ${movable(move, scope)})`;
}

type MoveSetting = Setting<"phase" | "cursor" | "failure" | "partsReleased" | "generationFiles">;

function moved(db: Database, move: Move, scope: Readonly<SQLWrapper>, set: MoveSetting = {}) {
  const { to } = MOVES[move];
  const now = Date.now();

  return db
    .update(restoreRuns)
    .set({ ...set, state: to, updatedAt: now, ...(ENDS.has(to) ? { finishedAt: now } : null) })
    .where(movable(move, scope));
}

function guardedMove(db: Database, move: Move, scope: Readonly<SQLWrapper>, set: MoveSetting = {}) {
  return { holds: awaits(move, scope), write: moved(db, move, scope, set) };
}

function sameRun({ id }: Run) {
  return eq(restoreRuns.id, id);
}

function sameUpload(run: Readonly<RestoreRow>): SQL {
  return sql`${sameRun(run)} and ${restoreRuns.createdAt} = ${run.createdAt} and ${restoreRuns.partManifest} is ${run.partManifest}`;
}

const SWEEP_CLAIMED_AT = sql`coalesce((select ${scheduledRuns.lastRunAt} from ${scheduledRuns} where ${scheduledRuns.task} = ${SWEEP_TASK}), 0)`;

export const KEPT_FOR_RESUME = sql`${restoreRuns.partsReleased} = 0 and ${movable("resume", NEWEST_RESTORE)} and ${restoreRuns.updatedAt} >= ${SWEEP_CLAIMED_AT} - ${RESTORE_PARTS_KEEP_MS}`;

export function restoreCreated(
  db: Database,
  { bytes, parts }: Readonly<Pick<RestoreRow, "bytes" | "parts">>,
) {
  const now = Date.now();

  return db
    .insert(restoreRuns)
    .values({
      state: "uploading",
      partManifest: "{}",
      bytes,
      parts,
      partBytes: RESTORE_PART_BYTES,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: restoreRuns.id });
}

export function partSelected(
  db: Database,
  run: Readonly<Pick<RestoreRow, "id" | "createdAt">>,
  part: number,
  version: string,
) {
  return db
    .update(restoreRuns)
    .set({
      updatedAt: Date.now(),
      partManifest: sql`json_set(${restoreRuns.partManifest}, ${'$."' + String(part) + '"'}, ${version})`,
    })
    .where(
      and(
        sameRun(run),
        eq(restoreRuns.createdAt, run.createdAt),
        eq(restoreRuns.state, "uploading"),
        sql`${restoreRuns.partManifest} is not null`,
      ),
    )
    .returning({ id: restoreRuns.id });
}

export function restoreStarted(
  db: Database,
  run: Readonly<RestoreRow>,
  ready: Readonly<SQLWrapper>,
) {
  return {
    holds: awaits("start", sql`${sameUpload(run)} and ${ready}`),
    write: moved(db, "start", sameRun(run), { generationFiles: true, ...entering("check") }),
  };
}

export function startRefused(db: Database, run: Readonly<RestoreRow>, failure: RestoreRefusal) {
  return moved(db, "refuseStart", sameUpload(run), { failure, partsReleased: true }).returning({
    id: restoreRuns.id,
  });
}

export function uploadCancelled(db: Database, run: Readonly<RestoreRow>) {
  const scope = sql`${sameRun(run)} and ${restoreRuns.createdAt} = ${run.createdAt}`;

  return moved(db, "cancelUpload", scope).returning();
}

export function abandonedUploadsCancelled(db: Database) {
  return moved(
    db,
    "abandonUpload",
    keptLongEnough(restoreRuns.updatedAt, RESTORE_PARTS_KEEP_MS, Date.now()),
  );
}

export function unresumablePartsReleased(db: Database) {
  return db
    .update(restoreRuns)
    .set({ partsReleased: true })
    .where(
      and(
        eq(restoreRuns.state, "paused"),
        eq(restoreRuns.partsReleased, false),
        sql`not (${KEPT_FOR_RESUME})`,
      ),
    );
}

export function restoreResumed(db: Database, id: number) {
  return guardedMove(db, "resume", sql`${sameRun({ id })} and ${KEPT_FOR_RESUME}`);
}

export function unwrittenCancelled(db: Database, id: number) {
  return guardedMove(
    db,
    "cancelUnwritten",
    sql`${sameRun({ id })} and ${NEWEST_RESTORE} and ${restoreRuns.wrote} = 0`,
    { failure: null },
  );
}

export function undoStarted(db: Database, id: number) {
  return guardedMove(
    db,
    "undo",
    sql`${sameRun({ id })} and ${NEWEST_RESTORE} and ${restoreRuns.wrote} = 1`,
    { ...entering("undoing"), failure: null },
  );
}

export function attemptsExhausted(db: Database, id: number) {
  return [moved(db, "pause", sameRun({ id })), moved(db, "giveUpUndo", sameRun({ id }))] as const;
}

export type Ending =
  | { readonly move: "finish" | "undone" }
  | { readonly move: "refuse"; readonly failure: RestoreRefusal };

export function restoreEnded(db: Database, run: Run, ending: Ending) {
  return ending.move === "refuse"
    ? moved(db, ending.move, sameRun(run), { failure: ending.failure })
    : moved(db, ending.move, sameRun(run));
}

export function restoreStepped(db: Database, run: Run, progress: RunProgress) {
  return db
    .update(restoreRuns)
    .set({ ...progress, updatedAt: Date.now() })
    .where(sameRun(run));
}

export function tallied(column: Tally, pairs: ReadonlyArray<readonly [string, SQL | number]>): SQL {
  const held = restoreRuns[column];
  const values = pairs.map(([name, delta]) => {
    const path = sql.raw(`'$."${name}"'`);
    return sql`${path}, coalesce(json_extract(${held}, ${path}), 0) + ${delta}`;
  });
  return sql`json_set(${held}, ${sql.join(values, sql`, `)})`;
}

export function restoreTallied(db: Database, run: Run, tallies: RunTallies) {
  return db.update(restoreRuns).set(tallies).where(sameRun(run));
}

export function libraryWritten(db: Database, run: Run) {
  return db
    .update(restoreRuns)
    .set({ restored: tallied("restored", [[RENAMED_TALLY, sql`changes()`]]), wrote: true })
    .where(sameRun(run));
}
