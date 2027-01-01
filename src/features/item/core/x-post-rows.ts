import { and, eq, exists, isNull, ne, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";

import { codePointCount } from "../../../core/contract/code-points.ts";
import type { XPostRole } from "../../../core/contract/x-post-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digestXPosts, digests, highlights, xPosts } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";

function postRows({ postText, posts }: Readonly<StoredThread>): ReadonlyArray<string> {
  const text = postText ?? "";

  return posts.map(({ id, role, author, postedAt, start, end }, position) =>
    JSON.stringify({
      id,
      role,
      position,
      author,
      postedAt,
      start: codePointCount(text, start),
      length: codePointCount(text.slice(start, end)),
    }),
  );
}

function leftOutPostsSaved(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  { posts }: Readonly<StoredThread>,
) {
  const digested = db
    .select({ one: sql`1` })
    .from(digests)
    .where(eq(digests.itemId, itemId));

  const highlighted = db
    .select({ one: sql`1` })
    .from(highlights)
    .where(and(eq(highlights.itemId, itemId), isNull(highlights.commentId)));

  return db
    .insert(digestXPosts)
    .select(
      db
        .select({ itemId: xPosts.itemId, id: xPosts.id })
        .from(xPosts)
        .where(
          and(
            eq(xPosts.itemId, itemId),
            ne(xPosts.role, "post"),
            not(
              among(
                xPosts.id,
                posts.map(({ id }) => id),
              ),
            ),
            or(exists(digested), exists(highlighted)),
          ),
        ),
    )
    .onConflictDoNothing();
}

export function leftOutPostList(itemId: Readonly<SQLWrapper>) {
  return sql`select json_group_array(id) from (select ${digestXPosts.id} as id from ${digestXPosts} where ${digestXPosts.itemId} = ${itemId} order by ${digestXPosts.id})`;
}

export function leftOutPostIds(itemId: Readonly<SQLWrapper>) {
  return sql<string>`(${leftOutPostList(itemId)})`.mapWith((ids: string) =>
    z.array(z.string()).parse(JSON.parse(ids)),
  );
}

export function leftOutPostsCarried(
  db: Database,
  itemId: number,
  ids: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return ids.length === 0
    ? []
    : [
        db
          .insert(digestXPosts)
          .select(
            db
              .select({
                itemId: sql<number>`${itemId}`.as("item_id"),
                id: sql<string>`carried.value`.as("id"),
              })
              .from(sql`json_each(${JSON.stringify(ids)}) as carried`)
              .where(sql`1`),
          )
          .onConflictDoNothing(),
      ];
}

export function leftOutPostsCleared(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  when?: SQL,
) {
  return db.delete(digestXPosts).where(and(eq(digestXPosts.itemId, itemId), when));
}

export function leftOutPostsDropped(db: Database, itemId: number, ids: ReadonlyArray<string>) {
  return leftOutPostsCleared(db, itemId, among(digestXPosts.id, ids));
}

export function postWrites(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  thread: Readonly<StoredThread>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    leftOutPostsSaved(db, itemId, thread),
    db.delete(xPosts).where(eq(xPosts.itemId, itemId)),
    ...jsonArrays(postRows(thread)).map((json) =>
      db.insert(xPosts).select(
        db
          .select({
            itemId: sql<number>`${itemId}`.as("item_id"),
            id: sql<string>`json_extract(value, '$.id')`.as("id"),
            role: sql<XPostRole>`json_extract(value, '$.role')`.as("role"),
            position: sql<number>`json_extract(value, '$.position')`.as("position"),
            author: sql<string>`json_extract(value, '$.author')`.as("author"),
            postedAt: sql<number | null>`json_extract(value, '$.postedAt')`.as("posted_at"),
            start: sql<number>`json_extract(value, '$.start')`.as("start"),
            length: sql<number>`json_extract(value, '$.length')`.as("length"),
          })
          .from(sql`json_each(${json})`),
      ),
    ),
  ];
}
