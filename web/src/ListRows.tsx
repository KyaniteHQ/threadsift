import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { ItemSort, ReadingState } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { ItemRow } from "./ItemRow.tsx";
import type { Attention } from "./ItemRow.tsx";
import type { More } from "./list-paging.ts";
import { drawnRows } from "./list-state.ts";
import type { Ready } from "./list-state.ts";
import { GhostItems, LoadingNote, RESULTS_ID } from "./ListParts.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { SharedItem } from "./SharedItem.tsx";
import { LOAD_FAILED } from "./text.ts";
import { shownState, useWishes } from "./use-marks.ts";
import type { Mark } from "./use-marks.ts";
import { useNearEnd } from "./use-near-end.ts";

const EAGER_ROWS = 8;

export interface RowProps {
  readonly cardImages: boolean;
  readonly openId: number | null;
  readonly attention: Attention;
  readonly attended: () => void;
  readonly tryAgain: (item: Item) => void;
  readonly open: (id: number) => void;
  readonly readerCard: number | null;
  readonly mark: Mark;
}

function ListedRow({
  item,
  state,
  sort,
  eager,
  loadedAt,
  shared,
}: Readonly<{
  item: Item;
  state: ReadingState;
  sort: ItemSort;
  eager: boolean;
  loadedAt: number;
  shared: Readonly<RowProps>;
}>) {
  const row = (
    <ItemRow
      item={item}
      state={state}
      mark={shared.mark}
      sort={sort}
      now={loadedAt}
      cardImages={shared.cardImages}
      eager={eager}
      isOpen={item.id === shared.openId}
      attention={item.id === shared.attention?.id ? shared.attention : null}
      attended={shared.attended}
      tryAgain={shared.tryAgain}
      open={shared.open}
    />
  );

  return item.id === shared.readerCard ? <SharedItem id={item.id}>{row}</SharedItem> : row;
}

function ItemList({
  items,
  sort,
  loadedAt,
  loadingMore,
  rows,
  shared,
}: Readonly<{
  items: ReadonlyArray<Item>;
  sort: ItemSort;
  loadedAt: number;
  loadingMore: boolean;
  rows: RefObject<HTMLOListElement | null>;
  shared: Readonly<RowProps>;
}>) {
  const wishes = useWishes();

  return (
    <ol ref={rows} role="list" className="items" aria-labelledby={RESULTS_ID}>
      {items.map((item, index) => (
        <li key={item.id}>
          <ListedRow
            item={item}
            state={shownState(item, wishes)}
            sort={sort}
            eager={index < EAGER_ROWS}
            loadedAt={loadedAt}
            shared={shared}
          />
        </li>
      ))}
      {loadingMore ? <GhostItems /> : null}
    </ol>
  );
}

function MoreRows({ state, more }: Readonly<{ state: More; more: () => void }>) {
  return (
    <>
      {state === "loading" ? <LoadingNote /> : null}
      <LoadMore
        variant="column"
        more={state}
        failedText={LOAD_FAILED}
        disabled={state === "loading"}
        loadMore={more}
      />
    </>
  );
}

export function LoadedList({
  list,
  more,
  shared,
}: Readonly<{
  list: Ready;
  more: () => void;
  shared: Readonly<RowProps>;
}>) {
  const rows = useRef<HTMLOListElement>(null);

  const waiting = list.next !== null && list.more === "idle";
  const loadingMore = list.next !== null && list.more === "loading";
  const { items: loaded, still, shelved, filters } = list;
  const items = useMemo(
    () => drawnRows({ items: loaded, still, shelved, filters }),
    [filters, loaded, shelved, still],
  );
  const bare = items.length === 0;

  useNearEnd(rows, items, waiting, more);

  useEffect(() => {
    if (bare && waiting) more();
  }, [bare, more, waiting]);

  return (
    <>
      {bare && !loadingMore ? null : (
        <ItemList
          items={items}
          sort={list.filters.sort}
          loadedAt={list.loadedAt}
          loadingMore={loadingMore}
          rows={rows}
          shared={shared}
        />
      )}
      {list.next === null || list.more === "reload-failed" ? null : (
        <MoreRows state={list.more} more={more} />
      )}
    </>
  );
}
