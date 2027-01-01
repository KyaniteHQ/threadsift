import { flushSync } from "react-dom";

import { MESSAGES } from "../base/messages.ts";
import { DELETE_LABEL, DELETION_TEXT, UNDO_LABEL } from "./delete-text.ts";
import type { DeletionNotice, Deletions } from "./deletions.ts";
import { focusKeptItem } from "./item-focus.ts";
import type { PressedItem } from "./pressed-item.ts";

function keyOf(id: number): string {
  return `delete-${String(id)}`;
}

const OFFERS_DELETE = new Set<DeletionNotice>(["changed", "processing", "failed", "asleep"]);

export function undoDeletion(deletions: Pick<Deletions, "keep">, id: number): void {
  flushSync(() => {
    deletions.keep(id);
  });
  focusKeptItem(id);
}

export function tellDeletion(
  deletions: Pick<Deletions, "press" | "keep">,
  item: PressedItem,
  notice: DeletionNotice,
): void {
  const { id, title } = item;
  const said = { text: DELETION_TEXT[notice], title };
  const undo = () => {
    undoDeletion(deletions, id);
  };
  const again = () => {
    deletions.press(item);
  };

  if (notice === "waiting") {
    MESSAGES.showLast(keyOf(id), {
      ...said,
      action: { label: UNDO_LABEL, run: undo, onEscape: true },
    });
  } else if (OFFERS_DELETE.has(notice)) {
    MESSAGES.show(keyOf(id), { ...said, action: { label: DELETE_LABEL, run: again } });
  } else {
    MESSAGES.show(keyOf(id), said);
  }
}

export function closeDeletionMessage(id: number): void {
  MESSAGES.close(keyOf(id));
}
