import { useCallback, useSyncExternalStore } from "react";

import { readingStateOf } from "../../../src/core/contract/item-contract.ts";
import type { ReadingState } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useLibraryStore } from "./library-store.ts";
import { closeMarkTrouble } from "./mark-messages.ts";
import type { Wishes } from "./marks.ts";
import { pressedOf } from "./pressed-item.ts";
import { MARK_LABELS } from "./reading-text.ts";

export type Mark = (item: Item, read: boolean) => void;

export function shownState(item: Readonly<Item>, wishes: Readonly<Wishes>): ReadingState {
  const wish = wishes.get(item.id);

  if (wish === undefined) return readingStateOf(item);

  return wish ? "read" : "unread";
}

export function markLabel(state: ReadingState): string {
  return state === "read" ? MARK_LABELS.unread : MARK_LABELS.read;
}

export function useWishes(): Wishes {
  const { marks } = useLibraryStore();

  return useSyncExternalStore(marks.subscribe, marks.wishes);
}

export function useMark(): Mark {
  const { marks } = useLibraryStore();

  return useCallback(
    (item, read) => {
      closeMarkTrouble();
      marks.press(pressedOf(item), read);
    },
    [marks],
  );
}
