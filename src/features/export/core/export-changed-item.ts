import { eq, sql } from "drizzle-orm";

import { EXPORT_PAGE_ROWS, EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type { ChangedPartial, IndexEntry } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import { aiTasks } from "../../../core/kernel/schema.ts";
import {
  againAttempt,
  chargedPartial,
  consumed,
  firstAttempt,
  pausedAt,
  refusedTask,
  triplesOf,
} from "./export-attempts.ts";
import type { ItemOutcome } from "./export-attempts.ts";
import {
  ExportReplacementRefused,
  PLAN_STATEMENTS,
  PUBLISH_STATEMENTS,
  roomFor,
  spent,
} from "./export-end-slice.ts";
import type { EndContext, EndProgress, WinningTable } from "./export-end-slice.ts";
import { attemptFolder } from "./export-format.ts";
import { itemEntries } from "./export-items.ts";
import { tablePage } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import { guardFits, stampOfId, stampedPlan, taskOfStamp } from "./export-stamp.ts";

const CHILD_TABLES = [
  "github_repos",
  "threads",
  "thread_comments",
  "media",
  "digests",
  "item_tags",
  "ai_tasks",
] as const satisfies ReadonlyArray<WinningTable>;

type Stage = (
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
) => Promise<ItemOutcome>;

async function oldTaskOf(ctx: Readonly<EndContext>, id: number): Promise<number> {
  return (await ctx.seenDigests.find(id))?.[1] ?? 0;
}

async function exportedRefs(ctx: Readonly<EndContext>, task: number): Promise<number> {
  return task > 0 ? ((await ctx.seenTasks.find(task))?.[1] ?? 0) : 0;
}

function missedOf(ctx: Readonly<EndContext>, id: number): number {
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

  return recordsStage(ctx, after, { ...begun, stage: "records", written, table: 0, after: 0 });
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

function winningTask({ stamp, tOld }: Readonly<ChangedPartial>): number {
  const task = stamp === null ? 0 : taskOfStamp(stamp);

  return task === tOld ? 0 : task;
}

const recordsStage: Stage = async (ctx, progress, partial) => {
  const table = CHILD_TABLES[partial.table];

  if (table === undefined) {
    return publishStage(ctx, progress, { ...partial, stage: "publish", table: 0, after: 0 });
  }

  const task = winningTask(partial);
  const next = { ...partial, table: partial.table + 1, after: 0 };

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

function publishReads(ctx: Readonly<EndContext>, id: number, tNew: number) {
  const { db } = ctx.ports;

  return db.batch([
    db.select({ stamp: sql<string | null>`${stampOfId(id)}` }).from(sql`(select 1)`),
    db.select({ itemId: aiTasks.itemId }).from(aiTasks).where(eq(aiTasks.id, tNew)),
  ] as const);
}

async function refusedPublication(
  ctx: Readonly<EndContext>,
  { replaced }: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
  { tNew, owner }: Readonly<{ tNew: number; owner: number | null }>,
): Promise<void> {
  if (replaced.unstorable !== null) {
    throw new ExportReplacementRefused("file-key", replaced.unstorable);
  }

  const [newRefs, oldRefs] = await Promise.all([
    exportedRefs(ctx, tNew),
    exportedRefs(ctx, partial.tOld),
  ]);

  refusedTask(partial, tNew, { tNew: newRefs, tOld: oldRefs, owner });
}

const publishStage: Stage = async (ctx, progress, partial) => {
  if (!roomFor(ctx, progress, { statements: PUBLISH_STATEMENTS })) {
    return pausedAt(progress, partial);
  }

  const { id, attempt, tOld, stamp } = partial;
  const tNew = stamp === null ? 0 : taskOfStamp(stamp);
  const line = await tablePage(ctx.ports.db, "items", {
    after: 0,
    limit: 1,
    budget: EXPORT_SLICE_BYTES,
    scope: { column: "id", id },
  });
  const [[stamped], [owner]] = await publishReads(ctx, id, tNew);
  const after = spent(progress, PUBLISH_STATEMENTS);
  const row = line.rows[0];

  if (row === undefined || stamped?.stamp === null || stamped === undefined) {
    return consumed(after, id);
  }
  if (stamped.stamp !== stamp) return filesStage(ctx, after, againAttempt(partial));

  await refusedPublication(ctx, progress, partial, { tNew, owner: owner?.itemId ?? null });

  if (!guardFits([...progress.published, [id, stamp]])) return pausedAt(after, partial);
  if (!ctx.writer.line([0, "items"], row, id)) return pausedAt(after, partial);

  return published(ctx, after, { row, entry: [id, attempt, tOld, tNew], stamp });
};

async function published(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  { row, entry, stamp }: Readonly<{ row: RecordRow; entry: IndexEntry; stamp: string }>,
): Promise<ItemOutcome> {
  const [id, , , tNew] = entry;
  if (!(await ctx.tasks.insert(triplesOf(entry)))) {
    throw new ExportReplacementRefused("task-shared", id);
  }

  const wasOpen = (await ctx.seenOpen.find(id)) !== null;
  const { replaced } = progress;
  const counted = {
    ...progress,
    published: [...progress.published, [id, stamp] as const],
    replaced: {
      ...replaced,
      published: replaced.published + 1,
      digests: replaced.digests + (tNew > 0 ? 1 : 0),
      openItems: replaced.openItems + (OPEN_WORK_FIELD in row ? 1 : 0),
      supersededOpen: replaced.supersededOpen + (wasOpen ? 1 : 0),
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
  const partial = chargedPartial(held, missedOf(ctx, held.id));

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
  return filesStage(ctx, progress, firstAttempt(id, listedAt, missedOf(ctx, id)));
}
