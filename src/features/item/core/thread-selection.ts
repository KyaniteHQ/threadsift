import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { digestGenerationBy } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items, threadComments, threads } from "../../../core/schema/schema.ts";
import { digestIndexed } from "./search-digest.ts";
import type { IndexedDigest } from "./search-digest.ts";

export interface CommentCandidate {
  readonly id: string;
  readonly parentId: string | null;
  readonly body: string;
}

export function keptCommentIds(): SQL<string> {
  return sql<string>`(select coalesce(json_group_array(id), '[]') from (select ${threadComments.id} as id from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = ${digestGenerationBy(items.id, "current")} and ${threadComments.kept} = 1 order by ${threadComments.position}))`;
}

function selected(kept: ReadonlyArray<string>): SQL {
  return sql`${threadComments.eligible} = 1 and ${among(threadComments.id, kept)}`;
}

function commentsWhere(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
  condition: Readonly<SQLWrapper>,
) {
  return db
    .select({ id: threadComments.id, body: threadComments.body })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, snapshot.itemId),
        eq(threadComments.generation, snapshot.generation),
        sql`${condition}`,
      ),
    )
    .orderBy(asc(threadComments.position));
}

async function bodiesWhere(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
  condition: Readonly<SQLWrapper>,
): Promise<ReadonlyArray<string>> {
  const rows = await commentsWhere(db, snapshot, condition);

  return rows.flatMap(({ body }) => (body === null ? [] : [body]));
}

export async function eligibleAmong(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
  ids: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  if (ids.length === 0) return [];

  const rows = await commentsWhere(db, snapshot, selected(ids));

  return rows.map(({ id }) => id);
}

export function keptBodiesOfItems(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({ itemId: threadComments.itemId, body: sql<string>`${threadComments.body}` })
    .from(threadComments)
    .where(
      and(
        among(threadComments.itemId, itemIds),
        sql`${threadComments.generation} = ${digestGenerationBy(threadComments.itemId, "current")}`,
        eq(threadComments.kept, true),
        isNotNull(threadComments.body),
      ),
    )
    .orderBy(asc(threadComments.itemId), asc(threadComments.position));
}

export function highlightedComments(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
  ids: ReadonlyArray<string>,
) {
  return ids.length === 0 ? Promise.resolve([]) : commentsWhere(db, snapshot, selected(ids));
}

export function commentsStored(
  snapshot: Readonly<{ itemId: number; generation: number }>,
  ids: ReadonlyArray<string>,
): SQL {
  return sql`not exists (select 1 from json_each(${JSON.stringify(ids)}) as sent where not exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${snapshot.itemId} and ${threadComments.generation} = ${snapshot.generation} and ${threadComments.id} = sent.value))`;
}

export async function commentCandidates(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
): Promise<ReadonlyArray<CommentCandidate>> {
  const rows = await db
    .select({ id: threadComments.id, parentId: threadComments.parentId, body: threadComments.body })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, snapshot.itemId),
        eq(threadComments.generation, snapshot.generation),
        eq(threadComments.eligible, true),
        isNotNull(threadComments.body),
      ),
    )
    .orderBy(asc(threadComments.depth), desc(threadComments.score), asc(threadComments.position));

  return rows.flatMap(({ id, parentId, body }) => (body === null ? [] : [{ id, parentId, body }]));
}

function selectionWrites(
  db: Database,
  published: Readonly<{ itemId: number; generation: number }>,
  kept: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const { itemId, generation } = published;

  return [
    db
      .update(threadComments)
      .set({ kept: selected(kept) })
      .where(and(eq(threadComments.itemId, itemId), eq(threadComments.generation, generation))),
    db
      .delete(threadComments)
      .where(
        and(eq(threadComments.itemId, itemId), sql`${threadComments.generation} <> ${generation}`),
      ),
    db
      .delete(threads)
      .where(and(eq(threads.itemId, itemId), sql`${threads.generation} <> ${generation}`)),
  ];
}

export async function keptSelection(
  db: Database,
  published: Readonly<{ itemId: number; generation: number }>,
  kept: ReadonlyArray<string>,
) {
  const comments = kept.length === 0 ? [] : await bodiesWhere(db, published, selected(kept));

  return (digest: Readonly<IndexedDigest>): ReadonlyArray<BatchItem<"sqlite">> => [
    ...selectionWrites(db, published, kept),
    ...digestIndexed(db, published.itemId, digest, comments),
  ];
}
