import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { CursorRow, SavedPosition } from "../../../src/core/contract/item-cursor.ts";

export type More = "idle" | "loading" | "failed";

type Before<Row> = (left: Readonly<Row>, right: Readonly<Row>) => boolean;

export const newerSaved: Before<SavedPosition> = (left, right) =>
  left.savedAt > right.savedAt || (left.savedAt === right.savedAt && left.id > right.id);

const olderSaved: Before<SavedPosition> = (left, right) => newerSaved(right, left);

const newerPosted: Before<CursorRow> = (left, right) =>
  left.postedAt === right.postedAt
    ? left.id > right.id
    : left.postedAt !== null && (right.postedAt === null || left.postedAt > right.postedAt);

const ORDER = {
  "saved-newest": newerSaved,
  "saved-oldest": olderSaved,
  "posted-newest": newerPosted,
} as const satisfies Readonly<Record<ItemSort, Before<CursorRow>>>;

export function precedes(
  sort: ItemSort,
  left: Readonly<CursorRow>,
  right: Readonly<CursorRow>,
): boolean {
  return ORDER[sort](left, right);
}

export function reaches<Row>(
  before: Before<Row>,
  page: Readonly<{ items: ReadonlyArray<Row> }>,
  edge: Readonly<Row> | undefined,
): boolean {
  const last = page.items.at(-1);

  return last === undefined || edge === undefined || !before(last, edge);
}
