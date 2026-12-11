import { z } from "zod";

import { CANONICAL_NUMBER_SOURCE, CanonicalNumberTextSchema } from "./canonical-number.ts";
import type { ItemSort } from "./item-contract.ts";
import { joinCursor, parseCursor as parseFields } from "./paging.ts";

export interface SavedPosition {
  readonly savedAt: number;
  readonly id: number;
}

export type ItemCursor =
  | ({ readonly sort: "saved-newest" | "saved-oldest" } & SavedPosition)
  | {
      readonly sort: "posted-newest";
      readonly postedAt: number | null;
      readonly id: number;
    };

type CursorRow = SavedPosition & { readonly postedAt: number | null };

const OLDEST = "oldest";
const POSTED = "posted";
const UNDATED = "none";

const DATE_TEXT = new RegExp(`^(?:0|-?${CANONICAL_NUMBER_SOURCE})$`, "u");

const DateTextSchema = z.string().regex(DATE_TEXT).transform(Number).pipe(z.int());

const ItemCursorSchema = z.union([
  z
    .tuple([DateTextSchema, CanonicalNumberTextSchema])
    .transform(([savedAt, id]): ItemCursor => ({ sort: "saved-newest", savedAt, id })),
  z
    .tuple([z.literal(OLDEST), DateTextSchema, CanonicalNumberTextSchema])
    .transform(([, savedAt, id]): ItemCursor => ({ sort: "saved-oldest", savedAt, id })),
  z
    .tuple([
      z.literal(POSTED),
      z.union([z.literal(UNDATED), DateTextSchema]),
      CanonicalNumberTextSchema,
    ])
    .transform(([, postedAt, id]): ItemCursor => ({
      sort: "posted-newest",
      postedAt: postedAt === UNDATED ? null : postedAt,
      id,
    })),
]);

export function cursorAfter(
  sort: ItemSort,
  { savedAt, postedAt, id }: Readonly<CursorRow>,
): ItemCursor {
  return sort === "posted-newest" ? { sort, postedAt, id } : { sort, savedAt, id };
}

export function formatCursor(cursor: Readonly<ItemCursor>): string {
  switch (cursor.sort) {
    case "saved-newest":
      return joinCursor(cursor.savedAt, cursor.id);
    case "saved-oldest":
      return joinCursor(OLDEST, cursor.savedAt, cursor.id);
    case "posted-newest":
      return joinCursor(POSTED, cursor.postedAt ?? UNDATED, cursor.id);
    default: {
      const exhaustive: never = cursor;

      return exhaustive;
    }
  }
}

export function parseCursor(text: string): ItemCursor | null {
  return parseFields(text, ItemCursorSchema);
}

export function parseSavedCursor(text: string): SavedPosition | null {
  const cursor = parseCursor(text);

  return cursor?.sort === "saved-newest" ? cursor : null;
}
