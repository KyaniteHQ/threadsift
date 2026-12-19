import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { media, threadComments, xAuthors, xPosts } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { latestGeneration } from "../../thread/core/thread-generation.ts";

export function authorReads(db: Database, itemId: number) {
  return [
    db
      .select({
        handle: xAuthors.handle,
        pictureMediaId: xAuthors.pictureMediaId,
        key: media.fileKey,
      })
      .from(xAuthors)
      .leftJoin(
        media,
        and(eq(media.id, xAuthors.pictureMediaId), eq(media.itemId, xAuthors.itemId)),
      )
      .where(eq(xAuthors.itemId, itemId)),
    db
      .select({ id: xPosts.id, author: xPosts.author })
      .from(xPosts)
      .where(eq(xPosts.itemId, itemId)),
    db
      .select({
        id: threadComments.id,
        author: threadComments.author,
        latest: sql<number>`${threadComments.generation} is (${latestGeneration(itemId)})`,
      })
      .from(threadComments)
      .where(eq(threadComments.itemId, itemId)),
  ] as const;
}

export interface AuthorsShown {
  readonly authors: ReadonlyArray<
    Readonly<{ handle: string; pictureMediaId: number | null; key: string | null }>
  >;
  readonly posts: ReadonlyArray<Readonly<{ id: string; author: string }>>;
  readonly replies: ReadonlyArray<Readonly<{ id: string; author: string | null; latest: number }>>;
}

interface Gone {
  readonly ids: Readonly<ReadonlySet<string>>;
  readonly olderThreads: boolean;
}

export function authorWithdrawal(
  db: Database,
  itemId: number,
  { authors, posts, replies }: Readonly<AuthorsShown>,
  { ids, olderThreads }: Readonly<Gone>,
) {
  const staying = new Set(
    [...posts, ...replies.filter(({ latest }) => !olderThreads || latest === 1)].flatMap(
      ({ id, author }) => (ids.has(id) || author === null ? [] : [author.toLowerCase()]),
    ),
  );
  const leaving = authors.filter(({ handle }) => !staying.has(handle));
  const kept = new Set(
    authors.flatMap(({ handle, pictureMediaId }) => (staying.has(handle) ? [pictureMediaId] : [])),
  );
  const removed = leaving.filter(({ pictureMediaId }) => !kept.has(pictureMediaId));

  return {
    keys: removed.flatMap(({ key }) => key ?? []),
    writes: [
      db.delete(xAuthors).where(
        and(
          eq(xAuthors.itemId, itemId),
          among(
            xAuthors.handle,
            leaving.map(({ handle }) => handle),
          ),
        ),
      ),
      db.delete(media).where(
        and(
          eq(media.itemId, itemId),
          eq(media.role, "author-picture"),
          among(
            media.id,
            removed.flatMap(({ pictureMediaId }) => pictureMediaId ?? []),
          ),
        ),
      ),
    ],
  };
}
