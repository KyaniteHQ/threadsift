import type { ItemSort } from "../../../src/core/contract/item-contract.ts";

export type More = "idle" | "loading" | "failed";

interface Saved {
  readonly id: number;
  readonly savedAt: number;
}

interface Posted extends Saved {
  readonly postedAt: number | null;
}

type Before<Row> = (left: Readonly<Row>, right: Readonly<Row>) => boolean;

export const newerSaved: Before<Saved> = (left, right) =>
  left.savedAt > right.savedAt || (left.savedAt === right.savedAt && left.id > right.id);

const olderSaved: Before<Saved> = (left, right) => newerSaved(right, left);

const newerPosted: Before<Posted> = (left, right) =>
  left.postedAt === right.postedAt
    ? left.id > right.id
    : left.postedAt !== null && (right.postedAt === null || left.postedAt > right.postedAt);

const ORDER = {
  "saved-newest": newerSaved,
  "saved-oldest": olderSaved,
  "posted-newest": newerPosted,
} as const satisfies Readonly<Record<ItemSort, Before<Posted>>>;

export function precedes(sort: ItemSort, left: Readonly<Posted>, right: Readonly<Posted>): boolean {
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
