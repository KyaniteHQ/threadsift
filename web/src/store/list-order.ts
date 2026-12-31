import type { SavedPosition } from "../../../src/core/contract/item-cursor.ts";

type Placed = Readonly<SavedPosition & { opened: boolean }>;

export function precedes(left: Placed, right: Placed): boolean {
  if (left.opened !== right.opened) return right.opened;

  return left.savedAt > right.savedAt || (left.savedAt === right.savedAt && left.id > right.id);
}
