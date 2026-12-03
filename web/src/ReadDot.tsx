import { useCallback } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { useDemoMode } from "./database-context.ts";
import { type RowIds, controlName } from "./ItemRowParts.tsx";
import { ROW_MARK_READ, ROW_MARK_UNREAD } from "./reader-text.ts";

export function ReadDot({
  item,
  ids,
  toggleRead,
}: Readonly<{ item: Item; ids: RowIds; toggleRead: (item: Item) => void }>) {
  const toggle = useCallback(() => {
    toggleRead(item);
  }, [item, toggleRead]);

  if (useDemoMode())
    return (
      <span className="it-dot" aria-hidden="true">
        <i />
      </span>
    );
  const label = item.readState === "unread" ? ROW_MARK_READ : ROW_MARK_UNREAD;

  return (
    <button
      type="button"
      className="it-dot"
      aria-labelledby={controlName(ids.read, ids)}
      aria-keyshortcuts="m"
      onClick={toggle}
    >
      <span id={ids.read} className="vh">
        {label}
      </span>
      <i />
    </button>
  );
}
