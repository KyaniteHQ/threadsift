import { sql } from "drizzle-orm";

import {
  EXPORT_PAGE_ROWS,
  EXPORT_SLICE_BYTES,
  REPLACED_TASK_IDS,
  REPLACED_TASK_PAGES_MAX,
} from "../../../core/contract/export-contract.ts";
import type { ExportTally } from "../../../core/contract/export-contract.ts";
import {
  RESTORE_ID_LIMIT,
  RESTORE_MANIFEST_BYTES,
} from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { indexPaged } from "./export-changed.ts";
import { OBJECT_ROWS } from "./export-chunks.ts";
import {
  ExportReplacementRefused,
  FINALIZE_STATEMENTS,
  paused,
  roomFor,
  spent,
} from "./export-end-slice.ts";
import type { EndContext, EndProgress } from "./export-end-slice.ts";
import { againTasksPath, manifestFile } from "./export-format.ts";
import type { Replaced } from "./export-format.ts";
import { tablePage } from "./export-records.ts";

const TEXT = new TextEncoder();

type Marks = EndProgress["replaced"]["marks"];

function nextStream(progress: Readonly<EndProgress>): EndProgress {
  return { ...progress, position: progress.position + 1, cursor: 0 };
}

export async function catalogStream(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  table: "topics" | "tags",
): Promise<EndProgress> {
  if (progress.replaced.published === 0) return nextStream(progress);
  if (!roomFor(ctx, progress, { statements: 1 + FINALIZE_STATEMENTS })) return paused(progress);

  const after = progress.replaced.catalogLast[table];
  const page = await tablePage(ctx.ports.db, table, {
    after,
    limit: EXPORT_PAGE_ROWS,
    budget: EXPORT_SLICE_BYTES - ctx.writer.used(),
  });
  const refused = page.rows.findIndex((row) => !ctx.writer.line([0, table], row, null));
  const taken = refused === -1 ? page.last : (page.rowids[refused - 1] ?? after);
  const read = {
    ...spent(progress, 1),
    replaced: {
      ...progress.replaced,
      catalogLast: { ...progress.replaced.catalogLast, [table]: taken },
    },
  };

  if (refused !== -1) return paused(read);
  if (page.done) return nextStream(read);

  return catalogStream(ctx, read, table);
}

async function changedAfterOf(db: Database, marks: Marks): Promise<number> {
  const list = JSON.stringify(marks);
  const [counted] = await db
    .select({ count: sql<number>`count(*)` })
    .from(
      sql`items join json_each(${list}) as mark on items.id > json_extract(mark.value, '$[0]') and items.id <= json_extract(mark.value, '$[1]')`,
    )
    .where(
      sql`items.fetched_at >= json_extract(mark.value, '$[2]') or exists (select 1 from digests where digests.item_id = items.id and digests.created_at >= json_extract(mark.value, '$[2]'))`,
    );

  return counted?.count ?? 0;
}

async function taskPaged(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
): Promise<EndProgress> {
  const at = progress.replaced.taskPages;

  if (at >= ctx.tasks.length) return progress;
  if (!roomFor(ctx, progress, { statements: 0, rows: REPLACED_TASK_IDS + OBJECT_ROWS })) {
    return paused(progress);
  }

  const rows = await ctx.tasks.rowsAt(at);

  if (!ctx.writer.file(againTasksPath(at + 1), TEXT.encode(JSON.stringify(rows)))) {
    return paused(progress);
  }

  return taskPaged(ctx, { ...progress, replaced: { ...progress.replaced, taskPages: at + 1 } });
}

function replacedOf(
  ctx: Readonly<EndContext>,
  { replaced }: Readonly<EndProgress>,
): Replaced | null {
  if (replaced.published === 0) return null;

  return {
    items: replaced.published,
    openItems: replaced.openItems,
    digests: replaced.digests,
    records: replaced.records,
    index: replaced.pages,
    tasks: ctx.tasks.bounds().map(({ first, last, count, kept }) => ({ first, last, count, kept })),
  };
}

async function manifestWritten(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  tally: Readonly<ExportTally>,
): Promise<EndProgress> {
  const changedAfter = await changedAfterOf(ctx.ports.db, progress.replaced.marks);
  const records = ctx.writer.records(progress.replaced.records);
  const done = {
    ...spent(progress, FINALIZE_STATEMENTS),
    replaced: { ...progress.replaced, records, changedAfter },
  };
  const replaced = replacedOf(ctx, done);
  const { file, sequences } = await manifestFile(ctx.ports.db, {
    createdAt: ctx.createdAt,
    tally,
    replaced,
  });
  const unreadable = replaced !== null && sequences.some((sequence) => sequence > RESTORE_ID_LIMIT);

  if (unreadable || file.bytes.length > RESTORE_MANIFEST_BYTES) {
    throw new ExportReplacementRefused("manifest", null);
  }

  if (!ctx.writer.fits(file.bytes.length)) return paused(done);

  ctx.writer.take([file]);

  return { ...nextStream(done), finished: true };
}

export async function finalize(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  tally: Readonly<ExportTally>,
): Promise<EndProgress> {
  const indexed = indexPaged(ctx, progress);

  if (indexed === null) return paused(progress);
  if (ctx.tasks.length > REPLACED_TASK_PAGES_MAX) throw new ExportReplacementRefused("pages", null);

  const tasked = await taskPaged(ctx, indexed);

  if (tasked.full) return tasked;
  if (!roomFor(ctx, tasked, { statements: FINALIZE_STATEMENTS })) return paused(tasked);

  return manifestWritten(ctx, tasked, tally);
}
