import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { threadComments, threads, xAuthors, xPosts } from "../../../core/schema/schema.ts";
import { latestGeneration } from "./thread-generation.ts";

export function itemThreadDropped(db: Database, itemId: number) {
  return [
    db.delete(threadComments).where(eq(threadComments.itemId, itemId)),
    db.delete(threads).where(eq(threads.itemId, itemId)),
    db.delete(xPosts).where(eq(xPosts.itemId, itemId)),
    db.delete(xAuthors).where(eq(xAuthors.itemId, itemId)),
  ] as const;
}

export function latestThreadMoved(db: Database, itemId: number, generation: number) {
  const latest = sql`(${latestGeneration(itemId)})`;

  return [
    db
      .delete(threadComments)
      .where(
        and(eq(threadComments.itemId, itemId), sql`${threadComments.generation} is not ${latest}`),
      ),
    db
      .delete(threads)
      .where(and(eq(threads.itemId, itemId), sql`${threads.generation} is not ${latest}`)),
    db
      .update(threadComments)
      .set({ generation, kept: false })
      .where(eq(threadComments.itemId, itemId)),
    db.update(threads).set({ generation }).where(eq(threads.itemId, itemId)),
  ] as const;
}

export function xRepliesOf(itemId: number) {
  return and(
    eq(threadComments.itemId, itemId),
    eq(threadComments.source, "x"),
    eq(threadComments.kind, "comment"),
  );
}

export function xRepliesDropped(db: Database, itemId: number, ids: ReadonlyArray<string>) {
  return db.delete(threadComments).where(and(xRepliesOf(itemId), among(threadComments.id, ids)));
}

export function xAuthorsDropped(db: Database, itemId: number, handles: ReadonlyArray<string>) {
  return db
    .delete(xAuthors)
    .where(and(eq(xAuthors.itemId, itemId), among(xAuthors.handle, handles)));
}

export interface PostsCut {
  readonly removed: ReadonlyArray<string>;
  readonly kept: ReadonlyArray<Readonly<{ id: string; start: number; length: number }>>;
}

export function xPostsCut(db: Database, itemId: number, { removed, kept }: Readonly<PostsCut>) {
  return [
    db.delete(xPosts).where(and(eq(xPosts.itemId, itemId), among(xPosts.id, removed))),
    db
      .update(xPosts)
      .set({
        start: sql`json_extract(place.value, '$.start')`,
        length: sql`json_extract(place.value, '$.length')`,
      })
      .from(sql`json_each(${JSON.stringify(kept)}) as place`)
      .where(
        sql`${xPosts.itemId} = ${itemId} and ${xPosts.id} = json_extract(place.value, '$.id')`,
      ),
  ] as const;
}
