import { and, eq, getTableColumns, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, searchParts, threadComments } from "../../../core/schema/schema.ts";
import type { HighlightRow, ItemRow } from "../../../core/schema/schema.ts";
import type { SearchPartKind } from "../../../core/schema/search-tables.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { reanchoredComments, reanchoredPost } from "./highlight-places.ts";
import { itemTextReplaced } from "./item-text-replaced.ts";
import { commentPartWrites, fetchedPartWrites, itemPartsDropped } from "./search.ts";
import { latestGeneration } from "./thread-generation.ts";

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

export function emptiedItem(db: Database, itemId: number, after: "absent" | "refetch") {
  const absent = after === "absent";

  return [
    clearedItem(db, itemId, absent ? "x-post-absent" : null),
    ...itemTextReplaced(db, eq(items.id, itemId), absent ? "post-gone" : "other-text"),
  ] as const;
}

type HeldHighlights = ReadonlyArray<Readonly<HighlightRow>>;

export function redigestedItemReads(db: Database, itemId: number) {
  return [
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .where(and(eq(highlights.itemId, itemId), isNotNull(highlights.commentId)))
      .orderBy(highlights.id),
    db
      .select({ id: threadComments.id, body: threadComments.body })
      .from(threadComments)
      .where(
        and(
          eq(threadComments.itemId, itemId),
          sql`${threadComments.generation} is (${latestGeneration(itemId)})`,
          sql`${threadComments.id} in (select ${highlights.commentId} from ${highlights} where ${highlights.itemId} = ${itemId})`,
        ),
      ),
  ] as const;
}

export interface Redigested {
  readonly generation: number;
  readonly comments: Readonly<{
    held: HeldHighlights;
    staying: ReadonlyArray<Readonly<{ id: string; body: string | null }>>;
  }>;
  readonly fetched?: Readonly<{ postText: string; title: string | null }> | null;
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

export function withdrawnReplies(
  db: Database,
  itemId: number,
  {
    gone,
    keptBodies,
  }: Readonly<{ gone: ReadonlyArray<string>; keptBodies: ReadonlyArray<string> }>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...STALE.itemChanged(db, eq(items.id, itemId)),
    ...commentHighlightsDropped(db, itemId, gone),
    ...commentPartWrites(db, eq(items.id, itemId), keptBodies),
  ];
}

export function postTextCut(
  db: Database,
  itemId: number,
  {
    lost,
    cut,
  }: Readonly<{
    lost: ReadonlyArray<number>;
    cut: Readonly<{
      kept: HeldHighlights;
      projection: string;
      title: string | null;
      postText: string;
    }> | null;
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
