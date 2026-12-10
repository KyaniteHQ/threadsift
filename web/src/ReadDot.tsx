import { useCallback } from "react";

import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { useDemoMode } from "./database-context.ts";
import { controlName } from "./ItemRowParts.tsx";
import type { RowIds } from "./ItemRowParts.tsx";
import { ROW_MARK_READ, ROW_MARK_UNREAD } from "./reader-text.ts";
import { READ_LABELS } from "./text.ts";

export function ReadDot({
  item,
  ids,
  toggleRead,
}: Readonly<{ item: ListItem; ids: RowIds; toggleRead: (item: ListItem) => void }>) {
  const toggle = useCallback(() => {
    toggleRead(item);
  }, [item, toggleRead]);

  const demo = useDemoMode();
  if (demo) {
    return (
      <span className="it-dot">
        <span className="vh">{READ_LABELS[item.readState]}</span>
        <i />
      </span>
    );
  }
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
