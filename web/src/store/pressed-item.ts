import type { Item } from "../../../src/core/contract/item-wire.ts";
import { itemNameOf } from "../data/item-text.ts";

export interface PressedItem extends Readonly<Pick<Item, "id" | "revision">> {
  readonly title: string;
  readonly processing: boolean;
}

export function pressedOf(item: Readonly<Item>): PressedItem {
  const { id, revision, status } = item;

  return {
    id,
    revision,
    title: itemNameOf(item),
    processing: status === "processing",
  };
}
