import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { CursorRow } from "../../../src/core/contract/item-cursor.ts";

export function precedes(
  sort: ItemSort,
  left: Readonly<CursorRow>,
  right: Readonly<CursorRow>,
): boolean {
  const dateOf = ({ savedAt, postedAt }: Readonly<CursorRow>) =>
    sort === "posted-newest" ? (postedAt ?? -Infinity) : savedAt;

  const [low, high] = sort === "saved-oldest" ? [left, right] : [right, left];
  const [lowDate, highDate] = [dateOf(low), dateOf(high)];

  return lowDate < highDate || (lowDate === highDate && low.id < high.id);
}
