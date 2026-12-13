import { END_STREAMS, EXPORT_SLICE_ITEMS } from "../../../core/contract/export-contract.ts";
import type { ExportTally, ReplacedTally } from "../../../core/contract/export-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { changedItems } from "./export-changed.ts";
import { chunkList, chunkStore } from "./export-chunks.ts";
import type { ChunkNaming, ChunkObject, ChunkRow, ChunkStore } from "./export-chunks.ts";
import { ExportReplacementRefused, againWriter } from "./export-end-slice.ts";
import type { EndContext, EndProgress } from "./export-end-slice.ts";
import { catalogStream, finalize } from "./export-finalize.ts";
import { marksOf, unstorableItem } from "./export-record-line.ts";
import type { RecordRow } from "./export-records.ts";
import type { Published } from "./export-stamp.ts";
import { taskRunList } from "./export-task-runs.ts";
import type { ZipFile } from "./zip.ts";

type CatalogLast = ReplacedTally["catalogLast"];

export interface Seen {
  readonly seenItems: ReadonlyArray<ChunkRow>;
  readonly seenDigests: ReadonlyArray<ChunkRow>;
  readonly catalogLast: Readonly<CatalogLast>;
  readonly unstorable: number | null;
}

const MISSES_MAX = 4 * EXPORT_SLICE_ITEMS;

function unstorableIn(
  progress: Readonly<Seen>,
  table: string,
  rows: ReadonlyArray<RecordRow>,
): Partial<Seen> {
  return progress.unstorable === null ? { unstorable: unstorableItem(table, rows) } : {};
}

export function seenIn(
  progress: Readonly<Seen>,
  table: string,
  page: Readonly<{ rows: ReadonlyArray<RecordRow>; last: number | null }>,
): Partial<Seen> {
  if (table === "topics" || table === "tags") {
    return { catalogLast: { ...progress.catalogLast, [table]: page.last } };
  }

  if (table === "items") {
    const marked = page.rows.flatMap((row) => {
      const marks = marksOf(row);

      return marks > 0 ? [[Number(row["id"]), marks]] : [];
    });

    return {
      seenItems: [...progress.seenItems, ...marked],
      ...unstorableIn(progress, table, page.rows),
    };
  }

  if (table !== "digests") return unstorableIn(progress, table, page.rows);

  const pairs = page.rows.map((row) => [Number(row["item_id"]), Number(row["task_id"])]);

  return { seenDigests: [...progress.seenDigests, ...pairs] };
}

function later(before: number | null, read: number | null): number | null {
  return before === null || read === null ? (read ?? before) : Math.max(before, read);
}

export function caughtUp(before: Readonly<CatalogLast>, read: Readonly<CatalogLast>): CatalogLast {
  return { topics: later(before.topics, read.topics), tags: later(before.tags, read.tags) };
}

export interface EndInput {
  readonly naming: ChunkNaming;
  readonly createdAt: number;
  readonly root: string;
  readonly tally: ExportTally;
  readonly position: number;
  readonly cursor: number;
  readonly used: number;
  readonly items: number;
  readonly statements: number;
  readonly seen: Readonly<{ items: ReadonlyArray<ChunkRow>; digests: ReadonlyArray<ChunkRow> }>;
}

export interface EndOutput {
  readonly files: ReadonlyArray<ZipFile>;
  readonly position: number;
  readonly cursor: number;
  readonly replaced: ReplacedTally;
  readonly finished: boolean;
  readonly objects: ReadonlyArray<ChunkObject>;
  readonly superseded: ReadonlyArray<string>;
  readonly published: Published;
}

async function streams(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  tally: Readonly<ExportTally>,
): Promise<EndProgress> {
  const stream = END_STREAMS[progress.position];

  if (progress.full || progress.finished || stream === undefined) return progress;

  switch (stream) {
    case "changed-items":
      return streams(ctx, await changedItems(ctx, progress), tally);
    case "changed-topics":
      return streams(ctx, await catalogStream(ctx, progress, "topics"), tally);
    case "changed-tags":
      return streams(ctx, await catalogStream(ctx, progress, "tags"), tally);
    case "finalize":
      return streams(ctx, await finalize(ctx, progress, tally), tally);
    default:
      return stream satisfies never;
  }
}

function startOf(input: Readonly<EndInput>, first: number): EndProgress {
  if (input.tally.replaced.misses.length > MISSES_MAX) {
    throw new ExportReplacementRefused("attempts", null);
  }

  return {
    position: input.position - first,
    cursor: input.cursor,
    replaced: input.tally.replaced,
    items: input.items,
    statements: input.statements,
    listedAt: null,
    published: [],
    full: false,
    finished: false,
  };
}

function missesAhead({ position, cursor, replaced }: Readonly<EndProgress>) {
  if (position > 0) return [];

  return position < 0 ? replaced.misses : replaced.misses.filter(([id]) => id > cursor);
}

async function endContext(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  input: Readonly<EndInput>,
  store: Readonly<ChunkStore>,
): Promise<EndContext> {
  const { replaced } = input.tally;
  const ctx = {
    ports,
    root: input.root,
    createdAt: input.createdAt,
    writer: againWriter(input.root, input.used),
    store,
    seenItems: chunkList(store, "seen-items", replaced.seenItems),
    seenDigests: chunkList(store, "seen-digests", replaced.seenDigests),
    taskRuns: taskRunList(
      store,
      replaced.taskRuns,
      input.seen.digests.map(([, task = 0]) => task),
    ),
    tasks: chunkList(store, "tasks", replaced.taskChunks),
    misses: replaced.misses,
  };

  await ctx.seenItems.append(input.seen.items);
  await ctx.seenDigests.append(input.seen.digests);

  return ctx;
}

function flushedLists(ctx: Readonly<EndContext>, store: Readonly<ChunkStore>, finished: boolean) {
  const lists = [ctx.seenItems, ctx.seenDigests, ctx.tasks] as const;

  if (finished) {
    store.supersede([
      ...lists.flatMap(({ keys }) => keys),
      ...ctx.taskRuns.runs.flat().map(({ key }) => key),
    ]);
  }

  const [seenItems = [], seenDigests = [], taskChunks = []] = finished
    ? []
    : lists.map((list) => list.flush());

  return { seenItems, seenDigests, taskRuns: finished ? [] : ctx.taskRuns.runs, taskChunks };
}

export async function endOfSlice(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  input: Readonly<EndInput>,
  first: number,
): Promise<EndOutput> {
  const store = chunkStore(ports.files, input.naming);
  const ctx = await endContext(ports, input, store);
  const start = startOf(input, first);
  const done = start.position < 0 ? start : await streams(ctx, start, input.tally);
  const records = ctx.writer.records(done.replaced.records);

  return {
    files: ctx.writer.files(),
    position: done.position + first,
    cursor: done.cursor,
    replaced: {
      ...done.replaced,
      ...flushedLists(ctx, store, done.finished),
      records,
      misses: missesAhead(done),
    },
    finished: done.finished,
    objects: store.objects(),
    superseded: store.superseded(),
    published: done.published,
  };
}
