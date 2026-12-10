import { useCallback, useState } from "react";

import { hasRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

type Seen = Readonly<{
  source: object;
  listed: ReadonlyArray<number>;
  empty: boolean;
  stale: number | null;
}>;

const NOTHING: ListState = { status: "loading", known: [] };

const START: Seen = { source: NOTHING, listed: [], empty: false, stale: null };

function seenAfter(seen: Seen, list: Readonly<ListState>, openId: number | null): Seen {
  if (seen.source === list || list.status !== "ready") return seen;

  if (hasRows(list)) {
    return {
      source: list,
      listed: list.items.map((item) => item.id),
      empty: false,
      stale: null,
    };
  }

  if (seen.empty) return { ...seen, source: list };

  const stale = openId !== null && seen.listed.includes(openId) ? openId : null;

  return { source: list, listed: seen.listed, empty: true, stale };
}

export function useStaleSelection(list: Readonly<ListState>, openId: number | null, pane: boolean) {
  const [seen, setSeen] = useState(START);
  const next = seenAfter(seen, list, openId);

  if (next !== seen) setSeen(next);

  const reveal = useCallback(() => {
    setSeen((current) => (current.stale === null ? current : { ...current, stale: null }));
  }, []);

  return { held: pane && next.stale !== null && next.stale === openId, reveal };
}
