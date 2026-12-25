import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { More } from "../base/list-paging.ts";
import { LOAD_FAILED } from "../base/text.ts";
import { GhostRows, LoadingNote } from "../frame/ListParts.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { drawnRows } from "../store/list-state.ts";
import type { Ready } from "../store/list-state.ts";
import { ItemGroups } from "./ItemGroups.tsx";
import type { RowProps } from "./ItemGroups.tsx";
import { useNearEnd } from "./use-near-end.ts";

function MoreRows({ state, more }: Readonly<{ state: More; more: () => void }>) {
  return (
    <>
      {state === "loading" ? (
        <>
          <LoadingNote />
          <ol className="it-list" aria-hidden="true">
            <GhostRows />
          </ol>
        </>
      ) : null}
      <LoadMore
        more={state}
        failedText={LOAD_FAILED}
        disabled={state === "loading"}
        loadMore={more}
      />
    </>
  );
}

function useMoreRows(
  rows: RefObject<HTMLElement | null>,
  items: ReadonlyArray<Item>,
  waiting: boolean,
  more: () => void,
): void {
  const bare = items.length === 0;

  useNearEnd(rows, items, waiting, more);

  useEffect(() => {
    if (bare && waiting) more();
  }, [bare, more, waiting]);
}

export function LoadedList({
  list,
  more,
  shared,
}: Readonly<{ list: Ready; more: () => void; shared: Readonly<RowProps> }>) {
  const rows = useRef<HTMLDivElement>(null);
  const { items: loaded, still, undrawn, filters } = list;

  const items = useMemo(
    () => drawnRows({ items: loaded, still, undrawn, filters }),
    [filters, loaded, undrawn, still],
  );

  useMoreRows(rows, items, list.next !== null && list.more === "idle", more);

  return (
    <div className="items">
      <ItemGroups
        ref={rows}
        items={items}
        sort={filters.sort}
        loadedAt={list.loadedAt}
        shared={shared}
      />
      {list.next === null || list.more === "reload-failed" ? null : (
        <MoreRows state={list.more} more={more} />
      )}
    </div>
  );
}
