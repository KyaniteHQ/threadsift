import { memo, useEffect, useId, useMemo } from "react";
import type { ReactNode } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { libraryPath } from "../base/address.ts";
import { LIST, LOADING_LABEL, LOAD_FAILED } from "../base/text.ts";
import { ContentColumn } from "../frame/ContentColumn.tsx";
import { GRID_CLASS } from "../frame/layout-class.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import { drawnRows, hasRows } from "../store/list-state.ts";
import type { ListState, Ready } from "../store/list-state.ts";
import { ItemRow } from "./ItemRow.tsx";
import type { RowProps } from "./ItemRow.tsx";
import { PICTURE_CLASS, ROW_CLASS } from "./row-class.ts";
import type { Weight } from "./row-class.ts";
import { useNearEnd } from "./use-near-end.ts";

const EAGER_ROWS = 8;

const GHOST_WIDTHS = ["w-10/12", "w-8/12", "w-9/12", "w-7/12", "w-11/12"] as const;

const LIST_GAP_CLASS = "mt-6 lg:mt-10";

const RESULTS_GAP_CLASS = "mt-2 lg:mt-3";

const HEADING_CLASS = {
  strong: "text-meta font-ctl lg:pt-6",
  quiet: "text-meta font-ctl lg:pt-3",
} as const satisfies Readonly<Record<Weight, string>>;

interface GroupProps {
  readonly name: string;
  readonly weight: Weight;
  readonly items: ReadonlyArray<Item>;
  readonly eager: number;
  readonly words: ReadonlyArray<string> | null;
  readonly shared: RowProps;
  readonly children?: ReactNode;
}

function Group({ name, weight, items, eager, words, shared, children }: GroupProps) {
  const id = useId();
  const { attention, ...row } = shared;

  return (
    <section
      aria-labelledby={id}
      className={`${words === null ? LIST_GAP_CLASS : RESULTS_GAP_CLASS} ${GRID_CLASS}`}
    >
      <h2 id={id} className={HEADING_CLASS[weight]}>
        {name}
      </h2>
      <div className="min-w-0">
        {children}
        <ul role="list">
          {items.map((item, at) => (
            <ItemRow
              key={item.id}
              item={item}
              words={words}
              eager={at < eager}
              attention={item.id === attention?.id ? attention : null}
              {...row}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Ghosts() {
  return (
    <div className={`${LIST_GAP_CLASS} ${GRID_CLASS}`} data-ghost>
      <output className={`block ${HEADING_CLASS.strong}`}>{LOADING_LABEL}</output>
      <div aria-hidden="true">
        {GHOST_WIDTHS.map((width) => (
          <div key={width} className={`${ROW_CLASS.strong} animate-ghost`}>
            <div className="flex-1">
              <div className={`h-6 bg-ghost ${width}`} />
              <div className="mt-2 h-6 w-5/12 bg-ghost" />
              <div className="mt-4 h-4 w-4/12 bg-ghost" />
            </div>
            <div className={PICTURE_CLASS.strong} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Groups({ items, shared }: Readonly<{ items: ReadonlyArray<Item>; shared: RowProps }>) {
  const end = items.findLastIndex(({ opened }) => !opened) + 1;
  const [waiting, read] = useMemo(() => [items.slice(0, end), items.slice(end)], [end, items]);

  return (
    <>
      {waiting.length === 0 ? null : (
        <Group
          name={LIST.toRead}
          weight="strong"
          items={waiting}
          eager={EAGER_ROWS}
          words={null}
          shared={shared}
        />
      )}
      {read.length === 0 ? null : (
        <Group
          name={LIST.read}
          weight="quiet"
          items={read}
          eager={EAGER_ROWS - waiting.length}
          words={null}
          shared={shared}
        />
      )}
    </>
  );
}

export function resultsName({ items, search }: Pick<Ready, "items" | "search">): string | null {
  if (search === null) return null;
  if (items.length === 0) return LIST.noMatches;

  return search.close ? LIST.closeMatches : LIST.bestMatches;
}

function Results({
  name,
  items,
  search,
  shared,
}: Readonly<{
  name: string;
  items: Ready["items"];
  search: NonNullable<Ready["search"]>;
  shared: RowProps;
}>) {
  return (
    <Group
      name={name}
      weight="quiet"
      items={items}
      eager={EAGER_ROWS}
      words={search.words}
      shared={shared}
    >
      {search.close ? <p className="py-3 text-body">{LIST.areClose}</p> : null}
    </Group>
  );
}

function Nothing({ list, clear }: Readonly<{ list: Ready; clear: () => void }>) {
  const searched = list.search !== null;

  return (
    <section className={`${RESULTS_GAP_CLASS} ${GRID_CLASS}`} data-empty>
      <h2 className={HEADING_CLASS.quiet}>{searched ? LIST.noMatches : LIST.noItems}</h2>
      <div>
        <p className="py-3 text-body">{searched ? LIST.nothingMatches : LIST.emptyTopic}</p>
        {searched ? (
          <button type="button" className={TEXT_BUTTON_CLASS} onClick={clear}>
            {LIST.clearSearch}
          </button>
        ) : (
          <InternalLink className={TEXT_BUTTON_CLASS} to={libraryPath({})}>
            {LIST.allItems}
          </InternalLink>
        )}
      </div>
    </section>
  );
}

function LoadedList({
  list,
  more,
  shared,
}: Readonly<{ list: Ready; more: () => boolean; shared: RowProps }>) {
  const { items: loaded, undrawn, search, next } = list;
  const items = useMemo(() => drawnRows({ items: loaded, undrawn }), [loaded, undrawn]);
  const waiting = next !== null && list.more === "idle";
  const bare = items.length === 0;
  const name = resultsName({ items, search });

  const { list: rows, more: press } = useLoadMoreFocus<HTMLDivElement>(more, {
    count: items.length,
    more: list.more === "reload-failed" ? "failed" : list.more,
    row: "[data-key]",
    link: "a",
  });

  useNearEnd(rows, items, waiting, more);

  useEffect(() => {
    if (bare && waiting) more();
  }, [bare, more, waiting]);

  return (
    <div ref={rows}>
      {name === null || search === null ? (
        <Groups items={items} shared={shared} />
      ) : (
        <Results name={name} items={items} search={search} shared={shared} />
      )}
      {next === null || list.more === "reload-failed" ? null : (
        <ContentColumn className="pt-3">
          <LoadMore more={list.more} failedText={LOAD_FAILED} loadMore={press} />
        </ContentColumn>
      )}
    </div>
  );
}

export const List = memo(function List({
  list,
  more,
  clear,
  ...shared
}: Readonly<RowProps & { list: ListState; more: () => boolean; clear: () => void }>) {
  if (list.status === "failed") return null;
  if (list.status === "loading") return <Ghosts />;
  if (!hasRows(list)) return <Nothing list={list} clear={clear} />;

  return <LoadedList list={list} more={more} shared={shared} />;
});
