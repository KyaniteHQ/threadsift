import { and, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { XPostGoneNote } from "../../../core/contract/x-read-note.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, searchParts } from "../../../core/schema/schema.ts";
import type { HighlightRow, ItemRow } from "../../../core/schema/schema.ts";
import { reanchoredComments, reanchoredPost } from "./highlight-places.ts";
import type { DisplayedAfter } from "./highlight-places.ts";
import { commentPartWrites } from "./search-comments.ts";
import { highlightPartsDropped } from "./search-highlights.ts";
import { DIGEST_PART_KINDS, WITHDRAWN_PART_KINDS } from "./search-part-facts.ts";
import { fetchedPartWrites, itemPartsDropped } from "./search.ts";

export function highlightsDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return [
    highlightPartsDropped(db, itemId, ids),
    db.delete(highlights).where(and(eq(highlights.itemId, itemId), among(highlights.id, ids))),
  ] as const;
}

function placedHighlightsDropped(db: Database, itemId: number, place: SQL) {
  const held = and(eq(highlights.itemId, itemId), place);

  return [
    db
      .delete(searchParts)
      .where(
        sql`${searchParts.highlightId} in ${db.select({ id: highlights.id }).from(highlights).where(held)}`,
      ),
    db.delete(highlights).where(held),
  ] as const;
}

export function commentHighlightsDropped(
  db: Database,
  itemId: number,
  commentIds: ReadonlyArray<string>,
) {
  return placedHighlightsDropped(db, itemId, among(highlights.commentId, commentIds));
}

export function postHighlightsDropped(db: Database, itemId: number) {
  return placedHighlightsDropped(db, itemId, isNull(highlights.commentId));
}

export type EmptiedFor = XPostGoneNote | "refetch";

export function emptiedItem(db: Database, itemId: number, after: EmptiedFor) {
  return db
    .update(items)
    .set({
      postText: null,
      postTextKey: null,
      title: null,
      author: null,
      postedAt: null,
      topicId: null,
      generation: sql`${items.generation} + 1`,
      fetch: "status",
      xNote: after === "refetch" ? null : after,
      reason: null,
    })
    .where(eq(items.id, itemId));
}

function regeneratedItem(
  db: Database,
  itemId: number,
  generation: number,
  fetched: Readonly<Pick<ItemRow, "postText" | "title">> | null | undefined,
) {
  return db
    .update(items)
    .set({ topicId: null, generation, ...fetched })
    .where(eq(items.id, itemId));
}

export function itemContentDropped(db: Database, itemId: number) {
  return [
    itemPartsDropped(db, eq(items.id, itemId), WITHDRAWN_PART_KINDS),
    db.delete(highlights).where(eq(highlights.itemId, itemId)),
  ] as const;
}

export function digestPartsDropped(db: Database, itemId: number) {
  return itemPartsDropped(db, eq(items.id, itemId), DIGEST_PART_KINDS);
}

type HeldHighlights = ReadonlyArray<Readonly<HighlightRow>>;

export interface Redigested {
  readonly generation: number;
  readonly comments: Readonly<{
    held: HeldHighlights;
    staying: NonNullable<DisplayedAfter["comments"]>;
  }>;
  readonly fetched?: Readonly<Pick<PostTextCut, "postText" | "title">> | null;
}

export function redigestedItem(
  db: Database,
  itemId: number,
  { generation, comments, fetched }: Readonly<Redigested>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    digestPartsDropped(db, itemId),
    ...reanchoredComments(db, itemId, comments.held, comments.staying),
    regeneratedItem(db, itemId, generation, fetched),
    ...commentPartWrites(db, eq(items.id, itemId), comments.staying),
  ];
}

export interface PostTextCut {
  readonly postText: string;
  readonly title: string | null;
  readonly projection: string;
}

export function postTextCut(
  db: Database,
  itemId: number,
  {
    lost,
    cut,
  }: Readonly<{
    lost: ReadonlyArray<number>;
    cut: Readonly<PostTextCut & { kept: HeldHighlights }> | null;
  }>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...highlightsDropped(db, itemId, lost),
    ...(cut === null
      ? []
      : [
          ...reanchoredPost(db, itemId, cut.kept, cut.projection),
          ...fetchedPartWrites(db, eq(items.id, itemId), { ...cut, source: "x" }),
        ]),
  ];
}
