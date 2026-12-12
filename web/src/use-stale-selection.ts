import { useCallback, useState } from "react";

import { hasRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

type Seen = Readonly<{
  empty: boolean;
  selected: number | null;
}>;

const START: Seen = { empty: false, selected: null };

function seenAfter(seen: Seen, list: Readonly<ListState>, openId: number | null): Seen {
  if (list.status !== "ready") return seen;

  if (!hasRows(list)) {
    return seen.empty ? seen : { empty: true, selected: seen.selected === openId ? openId : null };
  }

  const selected = openId !== null && list.items.some((item) => item.id === openId) ? openId : null;
  return !seen.empty && seen.selected === selected ? seen : { empty: false, selected };
}

export function useStaleSelection(list: Readonly<ListState>, openId: number | null, pane: boolean) {
  const [seen, setSeen] = useState(START);
  const next = seenAfter(seen, list, openId);

  if (next !== seen) setSeen(next);

  const reveal = useCallback(() => {
    setSeen((current) => (current.empty ? { ...current, selected: null } : current));
  }, []);

  return { held: pane && next.empty && openId !== null && next.selected === openId, reveal };
}
