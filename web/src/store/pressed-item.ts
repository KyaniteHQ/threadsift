import type { Item } from "../../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";

export interface PressedItem extends Readonly<Pick<Item, "id" | "revision">> {
  readonly title: string;
  readonly processing: boolean;
}

export function pressedOf(item: Readonly<Item>): PressedItem {
  const { id, revision, shownTitle, normalizedUrl, status } = item;

  return {
    id,
    revision,
    title: shownTitle ?? shownUrl(normalizedUrl),
    processing: status === "processing",
  };
}
