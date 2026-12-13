import { END_STREAMS, REPLACED_ATTEMPTS } from "../../../core/contract/export-contract.ts";
import type { ExportTally, ReplacedTally } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { changedItems } from "./export-changed.ts";
import { chunkList, chunkStore } from "./export-chunks.ts";
import type { ChunkNaming, ChunkObject, ChunkRow } from "./export-chunks.ts";
import { ExportReplacementRefused, againWriter } from "./export-end-slice.ts";
import type { EndContext, EndProgress } from "./export-end-slice.ts";
import { catalogStream, finalize } from "./export-finalize.ts";
import type { RecordRow } from "./export-records.ts";
import type { Published } from "./export-stamp.ts";
import type { ZipFile } from "./zip.ts";

export interface Seen {
  readonly seenOpen: ReadonlyArray<ChunkRow>;
  readonly seenDigests: ReadonlyArray<ChunkRow>;
  readonly catalogLast: Readonly<{ topics: number; tags: number }>;
}

export function seenIn(
  progress: Readonly<Seen>,
  table: string,
  page: Readonly<{ rows: ReadonlyArray<RecordRow>; last: number }>,
): Partial<Seen> {
  if (table === "topics" || table === "tags") {
    return { catalogLast: { ...progress.catalogLast, [table]: page.last } };
  }

  if (table === "items") {
    const open = page.rows.flatMap((row) => (OPEN_WORK_FIELD in row ? [[Number(row["id"])]] : []));

    return { seenOpen: [...progress.seenOpen, ...open] };
  }

  if (table !== "digests") return {};

  const pairs = page.rows.map((row) => [Number(row["item_id"]), Number(row["task_id"])]);

  return { seenDigests: [...progress.seenDigests, ...pairs] };
}

export function caughtUp(
  before: Readonly<{ topics: number; tags: number }>,
  read: Readonly<{ topics: number; tags: number }>,
) {
  return { topics: Math.max(before.topics, read.topics), tags: Math.max(before.tags, read.tags) };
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
  readonly seen: Readonly<{ open: ReadonlyArray<ChunkRow>; digests: ReadonlyArray<ChunkRow> }>;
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
  const { guardMiss } = input.tally.replaced;

  if (guardMiss !== null && guardMiss.count >= REPLACED_ATTEMPTS) {
    throw new ExportReplacementRefused("attempts", guardMiss.id);
  }

  return {
    position: input.position - first,
    cursor: input.cursor,
    replaced: { ...input.tally.replaced, guardMiss: null },
    items: input.items,
    statements: input.statements,
    listedAt: null,
    published: [],
    full: false,
    finished: false,
  };
}

export async function endOfSlice(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  input: Readonly<EndInput>,
  first: number,
): Promise<EndOutput> {
  const { replaced } = input.tally;
  const store = chunkStore(ports.files, input.naming);
  const ctx = {
    ports,
    root: input.root,
    createdAt: input.createdAt,
    writer: againWriter(input.root, input.used),
    seenOpen: chunkList(store, "seen-open", replaced.seenOpen),
    seenDigests: chunkList(store, "seen-digests", replaced.seenDigests),
    tasks: chunkList(store, "tasks", replaced.taskChunks),
  };

  await ctx.seenOpen.append(input.seen.open);
  await ctx.seenDigests.append(input.seen.digests);

  const start = startOf(input, first);
  const done = start.position < 0 ? start : await streams(ctx, start, input.tally);
  const records = ctx.writer.records(done.replaced.records);
  const lists = [ctx.seenOpen, ctx.seenDigests, ctx.tasks] as const;

  if (done.finished) store.supersede(lists.flatMap(({ keys }) => keys));

  const [seenOpen, seenDigests, taskChunks] = done.finished
    ? [[], [], []]
    : lists.map((list) => list.flush());

  return {
    files: ctx.writer.files(),
    position: done.position + first,
    cursor: done.cursor,
    replaced: {
      ...done.replaced,
      seenOpen: seenOpen ?? [],
      seenDigests: seenDigests ?? [],
      taskChunks: taskChunks ?? [],
      records,
    },
    finished: done.finished,
    objects: store.objects(),
    superseded: store.superseded(),
    published: done.published,
  };
}
