import { and, asc, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { NO_COMMENTS, commentsViewOf } from "../../../core/contract/comment-view.ts";
import type {
  CommentRow,
  CommentsView,
  ThreadReport,
} from "../../../core/contract/comment-view.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { eligibleDigest } from "../../../core/kernel/digest-opening.ts";
import type { DigestRule } from "../../../core/kernel/digest-stored.ts";
import { NOT_FAILED } from "../../../core/kernel/item-status.ts";
import { hasOpenJob } from "../../../core/kernel/job-rows.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { digests, items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import type { StoredThread } from "./stored-thread.ts";
import { digestCoversThread, latestGeneration, readGeneration } from "./thread-generation.ts";
import { commentReadable, keptByDigest } from "./thread-store.ts";

export { X_READER_COLUMNS } from "./x-reader-columns.ts";

export function readableBody(
  db: Database,
  itemId: number,
  commentId: string | null,
  generation: number,
) {
  return db
    .select({ body: threadComments.body })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, itemId),
        eq(threadComments.generation, generation),
        commentId === null ? sql`0` : eq(threadComments.id, commentId),
        eq(threadComments.kind, "comment"),
        commentReadable(),
      ),
    );
}

function threadRows(db: Database, itemId: number, rule: DigestRule) {
  const readable = commentReadable(rule);

  return db
    .select({
      source: threadComments.source,
      id: threadComments.id,
      parentId: threadComments.parentId,
      depth: threadComments.depth,
      kind: threadComments.kind,
      eligible: threadComments.eligible,
      kept: sql<boolean>`${keptByDigest(rule)}`.mapWith(Boolean),
      readable: sql<boolean>`${readable}`.mapWith(Boolean),
      author: sql<string | null>`case when ${readable} then ${threadComments.author} end`,
      byAuthor: sql<boolean>`(${readable} and ${threadComments.byAuthor} = 1)`.mapWith(Boolean),
      body: sql<string | null>`case when ${readable} then ${threadComments.body} end`,
      score: sql<number | null>`case when ${readable} then ${threadComments.score} end`,
      postedAt: sql<number | null>`case when ${readable} then ${threadComments.postedAt} end`,
    })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, itemId),
        sql`${threadComments.generation} = ${readGeneration(itemId, rule)}`,
      ),
    )
    .orderBy(asc(threadComments.position));
}

function threadReport(db: Database, itemId: number, rule: DigestRule) {
  return db
    .select({
      reported: threads.reported,
      archivedAt: threads.archivedAt,
      generation: threads.generation,
      published: sql<boolean>`${digestCoversThread(itemId, rule)}`.mapWith(Boolean),
      eligible:
        sql<boolean>`exists (select 1 from ${items} where ${items.id} = ${itemId} and ${eligibleDigest(sql`${NOT_FAILED} and not exists ${hasOpenJob()}`)})`.mapWith(
          Boolean,
        ),
      provider: sql<boolean>`${providerSet()}`.mapWith(Boolean),
      link: sql<
        string | null
      >`(select newest.post_link from ${threads} as newest where newest.item_id = ${threads}.item_id order by newest.generation desc limit 1)`,
    })
    .from(threads)
    .where(
      and(eq(threads.itemId, itemId), sql`${threads.generation} = ${readGeneration(itemId, rule)}`),
    );
}

export function threadReads(db: Database, itemId: number, rule: DigestRule) {
  return [threadRows(db, itemId, rule), threadReport(db, itemId, rule)] as const;
}

export function commentsOf(
  rows: ReadonlyArray<CommentRow>,
  report: ReadonlyArray<
    Readonly<{
      reported: number | null;
      archivedAt: number | null;
      generation: number;
      published: boolean;
      eligible: boolean;
      provider: boolean;
    }>
  >,
  postRevision: number,
  digest: Omit<ThreadReport["digest"], "provider" | "eligible">,
): CommentsView {
  const [thread] = report;

  if (thread === undefined) return NO_COMMENTS;

  const { reported, archivedAt, generation, published, provider } = thread;

  return commentsViewOf(rows, {
    reported,
    archive: archivedAt === null ? null : { at: archivedAt, withPost: generation === postRevision },
    published,
    digest: { ...digest, eligible: thread.eligible, provider },
  });
}

export const STORED_THREAD_COLUMNS = {
  hasThread: sql<boolean>`${readGeneration(items.id, "stored")} is not null`
    .mapWith(Boolean)
    .as("has_thread"),
  threadPublished: sql<boolean>`${digestCoversThread(items.id, "stored")}`
    .mapWith(Boolean)
    .as("thread_published"),
};

export function keptRowsOfItems(db: Database, itemIds: ReadonlyArray<number>) {
  const kept = keptByDigest("stored");

  return db
    .select({
      itemId: threadComments.itemId,
      source: threadComments.source,
      id: threadComments.id,
      parentId: threadComments.parentId,
      depth: threadComments.depth,
      kind: threadComments.kind,
      eligible: threadComments.eligible,
      kept: threadComments.kept,
      author: sql<string | null>`case when ${kept} then ${threadComments.author} end`,
      byAuthor: threadComments.byAuthor,
      body: sql<string | null>`case when ${kept} then ${threadComments.body} end`,
      score: threadComments.score,
      postedAt: threadComments.postedAt,
    })
    .from(items)
    .innerJoin(
      threadComments,
      and(
        eq(threadComments.itemId, items.id),
        sql`${threadComments.generation} = ${readGeneration(items.id, "stored")}`,
      ),
    )
    .where(among(items.id, itemIds))
    .orderBy(asc(items.id), asc(threadComments.position));
}

function readableWhenKept(row: CommentRow): CommentRow {
  return { ...row, readable: row.kept };
}

export function keptNodesOf(...args: Readonly<Parameters<typeof commentsOf>>) {
  const [rows, ...rest] = args;

  return commentsOf(
    rows.map((row) => readableWhenKept(row)),
    ...rest,
  ).nodes;
}

export function keptNodesOfItem(
  rows: ReadonlyArray<Omit<CommentRow, "readable">>,
  published: boolean,
) {
  return commentsViewOf(
    rows.map((row) => ({ ...row, readable: row.kept })),
    {
      reported: null,
      archive: null,
      published,
      digest: { outcome: "none", stored: published, provider: false, eligible: false },
    },
  ).nodes;
}

type StoredNode = Readonly<
  Pick<StoredThread["nodes"][number], "id" | "parentId" | "kind" | "body" | "eligible">
>;

interface Capture {
  readonly nodes: ReadonlyArray<StoredNode>;
  readonly linkedUrl: string | null;
}

async function captureAt(
  db: Database,
  itemId: number,
  generation: Readonly<SQLWrapper>,
): Promise<Capture> {
  const [nodes, [header]] = await db.batch([
    db
      .select({
        id: threadComments.id,
        parentId: threadComments.parentId,
        kind: threadComments.kind,
        body: threadComments.body,
        eligible: threadComments.eligible,
      })
      .from(threadComments)
      .where(
        and(eq(threadComments.itemId, itemId), sql`${threadComments.generation} = ${generation}`),
      )
      .orderBy(asc(threadComments.position)),
    db
      .select({ linkedUrl: threads.linkedUrl })
      .from(threads)
      .where(and(eq(threads.itemId, itemId), sql`${threads.generation} = ${generation}`)),
  ]);

  return { nodes, linkedUrl: header?.linkedUrl ?? null };
}

function holds(stored: Readonly<Capture>, fresh: Readonly<StoredThread> | null): boolean {
  const nodes = fresh?.nodes ?? [];

  return (
    stored.linkedUrl === (fresh?.source === "reddit" ? fresh.linkedUrl : null) &&
    stored.nodes.length === nodes.length &&
    stored.nodes.every((node, at) => {
      const next = nodes[at];

      return (
        next !== undefined &&
        node.id === next.id &&
        node.parentId === next.parentId &&
        node.kind === next.kind &&
        node.body === next.body &&
        node.eligible === next.eligible
      );
    })
  );
}

export async function newestCaptureHolds(
  db: Database,
  itemId: number,
  fresh: Readonly<StoredThread> | null,
): Promise<boolean> {
  return holds(await captureAt(db, itemId, sql`(${latestGeneration(itemId)})`), fresh);
}

export async function digestReusableAt(
  db: Database,
  itemId: number,
  fresh: Readonly<StoredThread> | null,
): Promise<number | null> {
  const [covered, [stored]] = await Promise.all([
    captureAt(db, itemId, readGeneration(itemId)),
    db.select({ generation: digests.generation }).from(digests).where(eq(digests.itemId, itemId)),
  ]);

  return stored !== undefined && holds(covered, fresh) ? stored.generation : null;
}
