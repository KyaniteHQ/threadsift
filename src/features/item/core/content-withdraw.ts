import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { projectText } from "../../../core/contract/text-projection.ts";
import { X_POST_GONE_NOTES } from "../../../core/contract/x-read-note.ts";
import { readCommentsWithdrawn } from "../../../core/digest-state/digest-withdraw.ts";
import { holdsSupplied } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { written } from "../../../core/library-hold/change.ts";
import { listed } from "../../../core/schema/schema-checks.ts";
import { items } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { reanchoredPost } from "./highlight-places.ts";
import { HOLDS_POST } from "./holds-content.ts";
import {
  commentHighlightsDropped,
  emptiedItem,
  itemContentDropped,
  postTextCut,
  redigestedItem,
} from "./item-withdrawal.ts";
import type { EmptiedFor, PostTextCut, Redigested } from "./item-withdrawal.ts";
import {
  authorPicturesDropped,
  itemMediaDropped,
  madePictureDropped,
  mediaDropped,
} from "./media-removal.ts";
import { staleCommentParts } from "./search-comments.ts";
import {
  itemThreadDropped,
  latestThreadMoved,
  xAuthorsDropped,
  xPostsCut,
  xRepliesDropped,
} from "./thread-removal.ts";
import type { PostsCut } from "./thread-removal.ts";
import { leftOutPostsDropped, leftOutPostsCleared } from "./x-post-rows.ts";

export type { Redigested } from "./item-withdrawal.ts";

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

export interface ContentGone {
  readonly keys: ReadonlyArray<string>;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
}

export function awaitsWithdrawal(): SQL {
  return sql`(coalesce(${items.xNote}, '') not in (${listed(X_POST_GONE_NOTES)}) or ${HOLDS_POST} or ${holdsSupplied()})`;
}

export function contentWithdrawn(db: Database, itemId: number, after: EmptiedFor) {
  return written([
    leftOutPostsCleared(db, itemId),
    ...itemContentDropped(db, itemId),
    ...itemThreadDropped(db, itemId),
    itemMediaDropped(db, itemId),
    emptiedItem(db, itemId, after),
  ]);
}

export function repliesWithdrawn(
  db: Database,
  itemId: number,
  {
    gone,
    olderThreads,
    shown,
  }: Readonly<{
    gone: ReadonlyArray<string>;
    olderThreads: boolean;
    shown: Readonly<AuthorsShown>;
  }>,
): ContentGone {
  const authors = authorsWithdrawn(db, itemId, shown, { ids: new Set(gone), olderThreads });

  return {
    keys: authors.keys,
    writes: [
      ...commentHighlightsDropped(db, itemId, gone),
      readCommentsWithdrawn(db, itemId, gone),
      xRepliesDropped(db, itemId, gone),
      staleCommentParts(db, eq(items.id, itemId)),
      ...authors.writes,
    ],
  };
}

export interface TextCut extends PostTextCut {
  readonly leftOut: ReadonlyArray<string>;
  readonly posts: Readonly<PostsCut>;
  readonly highlights: Readonly<{
    lost: ReadonlyArray<number>;
    kept: ReadonlyArray<Readonly<HighlightRow>>;
  }>;
  readonly photos: ReadonlyArray<Readonly<{ id: number; key: string | null }>>;
}

export function passageWithdrawn(
  db: Database,
  itemId: number,
  { posts, highlights, photos, projection, title, postText, leftOut }: Readonly<TextCut>,
  shown: Readonly<AuthorsShown>,
): ContentGone {
  const authors = authorsWithdrawn(db, itemId, shown, {
    ids: new Set(posts.removed),
    olderThreads: true,
  });

  return {
    keys: [...photos.flatMap(({ key }) => key ?? []), ...authors.keys],
    writes: [
      leftOutPostsDropped(db, itemId, [...posts.removed, ...leftOut]),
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

export function leftOutWithdrawn(
  db: Database,
  itemId: number,
  {
    ids,
    held,
    postText,
  }: Readonly<{
    ids: ReadonlyArray<string>;
    held: ReadonlyArray<Readonly<HighlightRow>>;
    postText: string | null;
  }>,
) {
  const lost = held.filter(({ start }) => start === null).map(({ id }) => id);
  const kept = held.filter(({ start }) => start !== null);

  return [
    leftOutPostsDropped(db, itemId, ids),
    ...postTextCut(db, itemId, { lost, cut: null }),
    ...(kept.length === 0
      ? []
      : reanchoredPost(db, itemId, kept, postText === null ? "" : projectText(postText))),
  ];
}

export function itemRedigested(db: Database, itemId: number, replaced: Readonly<Redigested>) {
  const generation = replaced.generation + 1;

  return written([
    ...latestThreadMoved(db, itemId, generation),
    ...redigestedItem(db, itemId, { ...replaced, generation }),
    madePictureDropped(db, itemId),
  ]);
}
