import { eq, sql } from "drizzle-orm";

import { EXPORT_PAGE_ROWS, EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type { ChangedPartial, IndexEntry } from "../../../core/contract/export-contract.ts";
import { aiTasks } from "../../../core/kernel/schema.ts";
import {
  againAttempt,
  chargedPartial,
  consumed,
  firstAttempt,
  pausedAt,
  refusedPublication,
  triplesOf,
} from "./export-attempts.ts";
import type { ItemOutcome } from "./export-attempts.ts";
import {
  CHILD_TABLES,
  ExportReplacementRefused,
  PLAN_STATEMENTS,
  isReadableId,
  PUBLISH_ROWS,
  PUBLISH_STATEMENTS,
  RUN_ROWS,
  roomFor,
  spent,
} from "./export-end-slice.ts";
import type { EndContext, EndProgress, WinningTable } from "./export-end-slice.ts";
import { attemptFolder } from "./export-format.ts";
import { itemEntries } from "./export-items.ts";
import { ITEM_MARKS, marksOf } from "./export-record-line.ts";
import { tablePage } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import { guardFits, stampOfId, stampedPlan, taskOfStamp } from "./export-stamp.ts";
import type { Published } from "./export-stamp.ts";

type Stage = (
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
) => Promise<ItemOutcome>;

function represented(task: number | null, id: number): number {
  if (task !== null && (task <= 0 || !isReadableId(task))) {
    throw new ExportReplacementRefused("task-id", id);
  }

  return task ?? 0;
}

async function oldTaskOf(ctx: Readonly<EndContext>, id: number): Promise<number> {
  const row = await ctx.seenDigests.find(id);

  return represented(row === null ? null : (row[1] ?? 0), id);
}

function spentOn(ctx: Readonly<EndContext>, id: number): number {
  return ctx.misses.find(([missed]) => missed === id)?.[1] ?? 0;
}

const filesStage: Stage = async (ctx, progress, partial) => {
  if (!roomFor(ctx, progress, { statements: PLAN_STATEMENTS })) return pausedAt(progress, partial);

  const place = {
    noteDue: partial.stage === "note",
    written: partial.written,
    used: ctx.writer.used(),
  };
  const read = await itemEntries(ctx.ports, partial.id, place, stampedPlan);
  const after = spent(progress, PLAN_STATEMENTS);
  const stamp = read.kind === "gone" ? null : read.read.stamp;

  if (read.kind === "gone" || stamp === null) return consumed(after, partial.id);
  if (partial.stamp !== null && stamp !== partial.stamp) {
    return filesStage(ctx, after, againAttempt(partial));
  }

  if (!guardFits([[partial.id, stamp]])) throw new ExportReplacementRefused("stamp", partial.id);

  represented(taskOfStamp(stamp), partial.id);

  const begun =
    partial.stamp === null
      ? { ...partial, stamp, tOld: await oldTaskOf(ctx, partial.id) }
      : partial;
  const folder = `${ctx.root}/${attemptFolder(partial.attempt)}`;

  ctx.writer.take(read.files.map(({ name, bytes }) => ({ name: `${folder}${name}`, bytes })));

  if (read.written !== null) {
    const stage = read.written.length > 0 ? "files" : begun.stage;

    return pausedAt(after, { ...begun, stage, written: read.written });
  }

  const written = [...partial.written, ...read.files.map(({ name }) => name)];

  return recordsStage(ctx, after, { ...begun, stage: "records", written, table: 0, after: null });
};

function taken(
  ctx: Readonly<EndContext>,
  place: readonly [number, WinningTable],
  rows: ReadonlyArray<RecordRow>,
  id: number,
): number {
  const refused = rows.findIndex((row) => !ctx.writer.line(place, row, id));

  return refused === -1 ? rows.length : refused;
}

function newTaskOf({ stamp }: Readonly<ChangedPartial>): number {
  return stamp === null ? 0 : (taskOfStamp(stamp) ?? 0);
}

function winningTask(partial: Readonly<ChangedPartial>): number {
  const task = newTaskOf(partial);

  return task === partial.tOld ? 0 : task;
}

const recordsStage: Stage = async (ctx, progress, partial) => {
  const table = CHILD_TABLES[partial.table];

  if (table === undefined) {
    return publishStage(ctx, progress, { ...partial, stage: "publish", table: 0, after: null });
  }

  const task = winningTask(partial);
  const next = { ...partial, table: partial.table + 1, after: null };

  if (table === "ai_tasks" && task === 0) return recordsStage(ctx, progress, next);
  if (!roomFor(ctx, progress, { statements: 1 + PUBLISH_STATEMENTS })) {
    return pausedAt(progress, partial);
  }

  const page = await tablePage(ctx.ports.db, table, {
    after: partial.after,
    limit: EXPORT_PAGE_ROWS,
    budget: EXPORT_SLICE_BYTES - ctx.writer.used(),
    scope:
      table === "ai_tasks" ? { column: "id", id: task } : { column: "item_id", id: partial.id },
  });
  const after = spent(progress, 1);
  const count = taken(ctx, [partial.attempt, table], page.rows, partial.id);

  if (count < page.rows.length) {
    return pausedAt(after, { ...partial, after: page.rowids[count - 1] ?? partial.after });
  }

  return recordsStage(ctx, after, page.done ? next : { ...partial, after: page.last });
};

async function publishReads(ctx: Readonly<EndContext>, id: number, tNew: number) {
  const { db } = ctx.ports;
  const stamped = db.select({ stamp: sql<string | null>`${stampOfId(id)}` }).from(sql`(select 1)`);

  if (tNew === 0) return { stamp: (await stamped)[0]?.stamp ?? null, owner: null };

  const [[read], [owner]] = await db.batch([
    stamped,
    db.select({ itemId: aiTasks.itemId }).from(aiTasks).where(eq(aiTasks.id, tNew)),
  ] as const);

  return { stamp: read?.stamp ?? null, owner: owner?.itemId ?? null };
}

async function countedRefs(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
  tNew: number,
): Promise<ChangedPartial> {
  const [run, newRefs, oldRefs] = partial.refs;

  if (run >= ctx.taskRuns.runs.length) return partial;
  if (!roomFor(ctx, progress, { statements: 0, rows: RUN_ROWS })) return partial;

  const readNew = ctx.taskRuns.referencesIn(run, tNew);
  const [inNew, inOld] = await Promise.all([
    readNew,
    tNew === partial.tOld ? readNew : ctx.taskRuns.referencesIn(run, partial.tOld),
  ]);
  const refs = [run + 1, newRefs + inNew, oldRefs + inOld] as const;

  return countedRefs(ctx, progress, { ...partial, refs }, tNew);
}

const publishStage: Stage = async (ctx, progress, held) => {
  const { id, attempt, tOld, stamp } = held;
  const tNew = newTaskOf(held);
  const partial = await countedRefs(ctx, progress, held, tNew);

  if (
    partial.refs[0] < ctx.taskRuns.runs.length ||
    !roomFor(ctx, progress, { statements: PUBLISH_STATEMENTS, rows: PUBLISH_ROWS })
  ) {
    return pausedAt(progress, partial);
  }

  const line = await tablePage(ctx.ports.db, "items", {
    after: null,
    limit: 1,
    budget: EXPORT_SLICE_BYTES,
    scope: { column: "id", id },
  });
  const reads = await publishReads(ctx, id, tNew);
  const after = spent(progress, PUBLISH_STATEMENTS);
  const row = line.rows[0];

  if (row === undefined || reads.stamp === null) return consumed(after, id);
  if (reads.stamp !== stamp) return filesStage(ctx, after, againAttempt(partial));

  refusedPublication(progress, partial, { tNew, owner: reads.owner });

  const publication = [id, stamp, partial.tries] as const;

  if (!guardFits([...progress.published, publication])) return pausedAt(after, partial);
  if (!ctx.writer.line([0, "items"], row, id)) return pausedAt(after, partial);

  return published(ctx, after, { row, entry: [id, attempt, tOld, tNew], publication });
};

async function published(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  {
    row,
    entry,
    publication,
  }: Readonly<{ row: RecordRow; entry: IndexEntry; publication: Published[number] }>,
): Promise<ItemOutcome> {
  const [id, , , tNew] = entry;
  if (!(await ctx.tasks.insert(triplesOf(entry)))) {
    throw new ExportReplacementRefused("task-shared", id);
  }

  const was = (await ctx.seenItems.find(id))?.[1] ?? 0;
  const is = marksOf(row);
  const { replaced } = progress;
  const [digests, pages] = replaced.pendingChange;
  const change = (mark: number) => (is & mark ? 1 : 0) - (was & mark ? 1 : 0);
  const counted = {
    ...progress,
    published: [...progress.published, publication],
    replaced: {
      ...replaced,
      published: replaced.published + 1,
      digests: replaced.digests + (tNew > 0 ? 1 : 0),
      openItems: replaced.openItems + (is & ITEM_MARKS.open ? 1 : 0),
      supersededOpen: replaced.supersededOpen + (was & ITEM_MARKS.open ? 1 : 0),
      pendingChange: [
        digests + change(ITEM_MARKS.digest),
        pages + change(ITEM_MARKS.page),
      ] as const,
      pending: [...replaced.pending, entry],
    },
  };

  return consumed(counted, id);
}

export async function resumed(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  held: Readonly<ChangedPartial>,
): Promise<ItemOutcome> {
  const partial = chargedPartial(held, spentOn(ctx, held.id));

  if (partial.stage === "note" || partial.stage === "files") {
    return filesStage(ctx, progress, partial);
  }
  if (partial.stage === "publish") return publishStage(ctx, progress, partial);

  const [stamped] = await ctx.ports.db
    .select({ stamp: sql<string | null>`${stampOfId(partial.id)}` })
    .from(sql`(select 1)`);
  const after = spent(progress, 1);

  if (stamped?.stamp === null || stamped === undefined) return consumed(after, partial.id);

  return stamped.stamp === partial.stamp
    ? recordsStage(ctx, after, partial)
    : filesStage(ctx, after, againAttempt(partial));
}

export function started(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  id: number,
  listedAt: number,
): Promise<ItemOutcome> {
  return filesStage(ctx, progress, firstAttempt(id, listedAt, spentOn(ctx, id)));
}
