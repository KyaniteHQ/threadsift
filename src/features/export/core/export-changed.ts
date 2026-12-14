import { and, asc, eq, exists, gt, gte, or, sql } from "drizzle-orm";

import { REPLACED_PAGE_IDS, REPLACED_PAGES_MAX } from "../../../core/contract/export-contract.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
import type { ItemOutcome } from "./export-attempts.ts";
import { resumed, started } from "./export-changed-item.ts";
import {
  CHILD_TABLES,
  ExportReplacementRefused,
  ITEM_ROWS,
  PLAN_STATEMENTS,
  PUBLISH_STATEMENTS,
  paused,
  roomFor,
  spent,
} from "./export-end-slice.ts";
import type { EndContext, EndProgress } from "./export-end-slice.ts";
import { againIndexPath } from "./export-format.ts";

const TEXT = new TextEncoder();

const LIST_IDS = 20;

const MARKS_MAX = 2000;

const ITEM_ROOM = {
  statements: PLAN_STATEMENTS + PUBLISH_STATEMENTS + CHILD_TABLES.length,
  items: 1,
  rows: ITEM_ROWS,
};

interface Listing {
  readonly ids: ReadonlyArray<number>;
  readonly listedAt: number;
  readonly short: boolean;
}

interface Stepped {
  readonly progress: EndProgress;
  readonly ended: boolean;
}

export function indexPaged(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
): EndProgress | null {
  const { pending, pages } = progress.replaced;
  const [first] = pending;
  const last = pending.at(-1);

  if (first === undefined || last === undefined) return progress;
  if (pages.length >= REPLACED_PAGES_MAX) throw new ExportReplacementRefused("pages", null);
  if (!ctx.writer.file(againIndexPath(pages.length + 1), TEXT.encode(JSON.stringify(pending)))) {
    return null;
  }

  const page = { first: first[0], last: last[0], count: pending.length };

  return { ...progress, replaced: { ...progress.replaced, pending: [], pages: [...pages, page] } };
}

async function listed(ctx: Readonly<EndContext>, cursor: number): Promise<Listing> {
  const { db } = ctx.ports;
  const listedAt = Date.now();
  const changedDigest = db
    .select({ one: sql`1` })
    .from(digests)
    .where(and(eq(digests.itemId, items.id), gte(digests.createdAt, ctx.createdAt)));
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(gt(items.id, cursor), or(gte(items.fetchedAt, ctx.createdAt), exists(changedDigest))),
    )
    .orderBy(asc(items.id))
    .limit(LIST_IDS);

  return { ids: rows.map(({ id }) => id), listedAt, short: rows.length < LIST_IDS };
}

function since(progress: Readonly<EndProgress>, listedAt: number): EndProgress {
  return { ...progress, listedAt: Math.min(progress.listedAt ?? listedAt, listedAt) };
}

function working(progress: Readonly<EndProgress>, listedAt: number): EndProgress {
  return since({ ...progress, items: progress.items + 1 }, listedAt);
}

function after(
  ctx: Readonly<EndContext>,
  outcome: Readonly<ItemOutcome>,
  listing: Readonly<Listing> | null,
): Promise<Stepped> {
  if (outcome.kind === "paused") {
    return Promise.resolve({ progress: outcome.progress, ended: false });
  }

  const { cursor } = outcome.progress;
  const rest =
    listing === null ? null : { ...listing, ids: listing.ids.filter((id) => id > cursor) };

  return step(ctx, outcome.progress, rest);
}

async function step(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
  listing: Readonly<Listing> | null,
): Promise<Stepped> {
  const stopped = { progress: paused(progress), ended: false };

  if (progress.replaced.pending.length >= REPLACED_PAGE_IDS) {
    const paged = indexPaged(ctx, progress);

    return paged === null ? stopped : step(ctx, paged, listing);
  }

  const { partial } = progress.replaced;

  if (partial !== null) {
    if (!roomFor(ctx, progress, ITEM_ROOM)) return stopped;

    return after(ctx, await resumed(ctx, working(progress, partial.listedAt), partial), listing);
  }

  const [id, ...rest] = listing?.ids ?? [];

  if (id === undefined || listing === null) {
    if (listing?.short === true) return { progress, ended: true };
    if (!roomFor(ctx, progress, { statements: 1 })) return stopped;

    const next = await listed(ctx, progress.cursor);

    return step(ctx, since(spent(progress, 1), next.listedAt), next);
  }

  if (!roomFor(ctx, progress, ITEM_ROOM)) return stopped;

  const outcome = await started(ctx, working(progress, listing.listedAt), id, listing.listedAt);

  return after(ctx, outcome, { ...listing, ids: rest });
}

type Marks = EndProgress["replaced"]["marks"];

function merged(marks: Marks): Marks {
  const [first, second, ...rest] = marks;

  if (marks.length <= MARKS_MAX || first === undefined || second === undefined) return marks;

  return [[first[0], second[1], Math.min(first[2], second[2])], ...rest];
}

function marked(progress: Readonly<EndProgress>, start: number, ended: boolean): EndProgress {
  if (!ended && progress.cursor === start) return progress;

  const through = ended ? Number.MAX_SAFE_INTEGER : progress.cursor;
  const mark = [start, through, progress.listedAt ?? Date.now()] as const;
  const { replaced } = progress;

  return { ...progress, replaced: { ...replaced, marks: merged([...replaced.marks, mark]) } };
}

export async function changedItems(
  ctx: Readonly<EndContext>,
  progress: Readonly<EndProgress>,
): Promise<EndProgress> {
  const { progress: done, ended } = await step(ctx, progress, null);
  const counted = marked(done, progress.cursor, ended);

  return ended ? { ...counted, position: counted.position + 1, cursor: 0 } : counted;
}
