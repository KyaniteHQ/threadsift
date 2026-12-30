import { useEffect, useMemo } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { More } from "../base/list-paging.ts";
import { LOAD_FAILED } from "../base/text.ts";
import { GhostRows, LoadingNote } from "../frame/ListParts.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import type { LoadMorePress } from "../kit/use-load-more-focus.ts";
import { drawnRows } from "../store/list-state.ts";
import type { Ready } from "../store/list-state.ts";
import { searchHeading } from "../store/view-text.ts";
import { ItemGroups } from "./ItemGroups.tsx";
import type { RowProps } from "./ItemGroups.tsx";
import { useNearEnd } from "./use-near-end.ts";

function MoreRows({ state, more }: Readonly<{ state: More; more: LoadMorePress }>) {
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
  more: () => boolean,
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
}: Readonly<{ list: Ready; more: () => boolean; shared: Readonly<RowProps> }>) {
  const { items: loaded, undrawn, filters } = list;
  const items = useMemo(() => drawnRows({ items: loaded, undrawn }), [loaded, undrawn]);

  const { list: rows, more: press } = useLoadMoreFocus<HTMLDivElement>(more, {
    count: items.length,
    more: list.more === "reload-failed" ? "failed" : list.more,
    row: ".it",
    link: ".it-open",
  });

  useMoreRows(rows, items, list.next !== null && list.more === "idle", more);

  return (
    <div className="items">
      <ItemGroups
        ref={rows}
        items={items}
        sort={filters.sort}
        loadedAt={list.loadedAt}
        words={list.search?.words ?? null}
        heading={searchHeading(list)}
        shared={shared}
      />
      {list.next === null || list.more === "reload-failed" ? null : (
        <MoreRows state={list.more} more={press} />
      )}
    </div>
  );
}
