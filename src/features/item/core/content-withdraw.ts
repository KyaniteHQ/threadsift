import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { written } from "../../../core/library-hold/change.ts";
import { items, media, threadComments, xAuthors, xPosts } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import {
  emptiedItem,
  itemContentDropped,
  postTextCut,
  redigestedItem,
  withdrawnReplies,
} from "./item-withdrawal.ts";
import type { Redigested } from "./item-withdrawal.ts";
import { authorPicturesDropped, itemMediaDropped, mediaDropped } from "./media-removal.ts";
import { latestGeneration } from "./thread-generation.ts";
import {
  itemThreadDropped,
  latestThreadMoved,
  xAuthorsDropped,
  xPostsCut,
  xRepliesDropped,
} from "./thread-removal.ts";

export type { Redigested } from "./item-withdrawal.ts";

export function authorsShownReads(db: Database, itemId: number) {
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

function authorsWithdrawn(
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
      xAuthorsDropped(
        db,
        itemId,
        leaving.map(({ handle }) => handle),
      ),
      authorPicturesDropped(
        db,
        itemId,
        removed.flatMap(({ pictureMediaId }) => pictureMediaId ?? []),
      ),
    ],
  };
}

interface ContentGone {
  readonly keys: ReadonlyArray<string>;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
}

export function awaitsWithdrawal(): SQL {
  return sql`(${items.xNote} is not 'x-post-absent' or ${HOLDS_CONTENT})`;
}

export function contentWithdrawn(db: Database, itemId: number, after: "absent" | "refetch") {
  return written([
    ...itemContentDropped(db, itemId),
    ...itemThreadDropped(db, itemId),
    itemMediaDropped(db, itemId),
    ...emptiedItem(db, itemId, after),
  ]);
}

export function repliesWithdrawn(
  db: Database,
  itemId: number,
  {
    gone,
    keptBodies,
    olderThreads,
    shown,
  }: Readonly<{
    gone: ReadonlyArray<string>;
    keptBodies: ReadonlyArray<string>;
    olderThreads: boolean;
    shown: Readonly<AuthorsShown>;
  }>,
): ContentGone {
  const authors = authorsWithdrawn(db, itemId, shown, { ids: new Set(gone), olderThreads });

  return {
    keys: authors.keys,
    writes: [
      ...withdrawnReplies(db, itemId, { gone, keptBodies }),
      xRepliesDropped(db, itemId, gone),
      ...authors.writes,
    ],
  };
}

export interface TextCut {
  readonly postText: string;
  readonly title: string | null;
  readonly projection: string;
  readonly posts: Readonly<{
    removed: ReadonlyArray<string>;
    kept: ReadonlyArray<Readonly<{ id: string; start: number; length: number }>>;
  }>;
  readonly highlights: Readonly<{
    lost: ReadonlyArray<number>;
    kept: ReadonlyArray<Readonly<HighlightRow>>;
  }>;
  readonly photos: ReadonlyArray<Readonly<{ id: number; key: string }>>;
}

export function passageWithdrawn(
  db: Database,
  itemId: number,
  { posts, highlights, photos, projection, title, postText }: Readonly<TextCut>,
  shown: Readonly<AuthorsShown>,
): ContentGone {
  const authors = authorsWithdrawn(db, itemId, shown, {
    ids: new Set(posts.removed),
    olderThreads: true,
  });

  return {
    keys: [...photos.map(({ key }) => key), ...authors.keys],
    writes: [
      ...xPostsCut(db, itemId, posts),
      ...postTextCut(db, itemId, {
        lost: highlights.lost,
        cut: { kept: highlights.kept, projection, title, postText },
      }),
      ...authors.writes,
      mediaDropped(
        db,
        itemId,
        photos.map(({ id }) => id),
      ),
    ],
  };
}

export function lostHighlightsWithdrawn(db: Database, itemId: number, lost: ReadonlyArray<number>) {
  return postTextCut(db, itemId, { lost, cut: null });
}

export function itemRedigested(db: Database, itemId: number, replaced: Readonly<Redigested>) {
  const generation = replaced.generation + 1;

  return written([
    ...latestThreadMoved(db, itemId, generation),
    ...redigestedItem(db, itemId, { ...replaced, generation }),
  ]);
}
