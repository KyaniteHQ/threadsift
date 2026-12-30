import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { threadComments, threads } from "../../../core/schema/schema.ts";
import { digestPartWrites } from "./search.ts";
import type { IndexedDigest } from "./search.ts";

export interface ThreadAt {
  readonly itemId: number;
  readonly generation: number;
}

export interface CommentCandidate {
  readonly id: string;
  readonly parentId: string | null;
  readonly body: string;
}

function selected(kept: ReadonlyArray<string>): SQL {
  return sql`${threadComments.eligible} = 1 and ${among(threadComments.id, kept)}`;
}

function commentsWhere(
  db: Database,
  snapshot: Readonly<ThreadAt>,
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

export function highlightedComments(
  db: Database,
  snapshot: Readonly<ThreadAt>,
  ids: ReadonlyArray<string>,
) {
  return ids.length === 0 ? Promise.resolve([]) : commentsWhere(db, snapshot, selected(ids));
}

export function commentsStored(snapshot: Readonly<ThreadAt>, ids: ReadonlyArray<string>): SQL {
  return sql`not exists (select 1 from json_each(${JSON.stringify(ids)}) as sent where not exists (select 1 from ${threadComments} where ${threadComments.itemId} = ${snapshot.itemId} and ${threadComments.generation} = ${snapshot.generation} and ${threadComments.id} = sent.value))`;
}

export async function commentCandidates(
  db: Database,
  snapshot: Readonly<ThreadAt>,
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
  published: Readonly<ThreadAt>,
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

export function keptSelection(
  db: Database,
  published: Readonly<ThreadAt>,
  kept: ReadonlyArray<string>,
) {
  return (digest: Readonly<IndexedDigest>): ReadonlyArray<BatchItem<"sqlite">> => [
    ...selectionWrites(db, published, kept),
    ...digestPartWrites(db, published.itemId, digest),
  ];
}
