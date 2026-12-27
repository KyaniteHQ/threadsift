import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, searchParts } from "../../../core/schema/schema.ts";
import type { HighlightRow, ItemRow } from "../../../core/schema/schema.ts";
import type { SearchPartKind } from "../../../core/schema/search-tables.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { reanchoredComments, reanchoredPost } from "./highlight-places.ts";
import type { DisplayedAfter } from "./highlight-places.ts";
import { itemTextReplaced } from "./item-text-replaced.ts";
import { commentPartWrites, fetchedPartWrites, itemPartsDropped } from "./search.ts";

const DIGESTED_PARTS: ReadonlyArray<SearchPartKind> = [
  "digest-title",
  "summary",
  "tags",
  "comment",
];

const CONTENT_PARTS: ReadonlyArray<SearchPartKind> = [
  ...DIGESTED_PARTS,
  "title",
  "post-text",
  "highlight",
];

function highlightsDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return [
    db
      .delete(searchParts)
      .where(and(eq(searchParts.itemId, itemId), among(searchParts.highlightId, ids))),
    db.delete(highlights).where(and(eq(highlights.itemId, itemId), among(highlights.id, ids))),
  ] as const;
}

function commentHighlightsDropped(db: Database, itemId: number, commentIds: ReadonlyArray<string>) {
  const held = and(eq(highlights.itemId, itemId), among(highlights.commentId, commentIds));

  return [
    db
      .delete(searchParts)
      .where(
        sql`${searchParts.highlightId} in ${db.select({ id: highlights.id }).from(highlights).where(held)}`,
      ),
    db.delete(highlights).where(held),
  ] as const;
}

function clearedItem(db: Database, itemId: number, xNote: ItemRow["xNote"]) {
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
      xNote,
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
    itemPartsDropped(db, itemId, CONTENT_PARTS),
    db.delete(highlights).where(eq(highlights.itemId, itemId)),
  ] as const;
}

export type EmptiedFor = "absent" | "refetch";

export function emptiedItem(db: Database, itemId: number, after: EmptiedFor) {
  const absent = after === "absent";

  return [
    clearedItem(db, itemId, absent ? "x-post-absent" : null),
    ...itemTextReplaced(db, eq(items.id, itemId), absent ? "post-gone" : "other-text"),
  ] as const;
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
    itemPartsDropped(db, itemId, DIGESTED_PARTS),
    ...reanchoredComments(db, itemId, comments.held, comments.staying),
    regeneratedItem(db, itemId, generation, fetched),
    ...itemTextReplaced(db, eq(items.id, itemId), "other-text"),
  ];
}

export interface RepliesGone {
  readonly gone: ReadonlyArray<string>;
  readonly keptBodies: ReadonlyArray<string>;
}

export function withdrawnReplies(
  db: Database,
  itemId: number,
  { gone, keptBodies }: Readonly<RepliesGone>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...STALE.itemChanged(db, eq(items.id, itemId)),
    ...commentHighlightsDropped(db, itemId, gone),
    ...commentPartWrites(db, eq(items.id, itemId), keptBodies),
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
          ...fetchedPartWrites(db, eq(items.id, itemId), cut),
        ]),
  ];
}
