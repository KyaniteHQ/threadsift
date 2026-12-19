import { memo, useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import type { Settings } from "../../design/system/settings-table.ts";
import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { useViewer } from "./database-context.ts";
import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult } from "./filters.ts";
import { ItemRow } from "./ItemRow.tsx";
import type { Attention } from "./ItemRow.tsx";
import type { More } from "./list-paging.ts";
import type { ListState } from "./list-state.ts";
import { LoadMore } from "./LoadMore.tsx";
import { SharedItem } from "./SharedItem.tsx";
import { DEMO_TEXT, EMPTY_LIST, LOADING_LABEL, LOAD_FAILED } from "./text.ts";
import { useNearEnd } from "./use-near-end.ts";

const SKELETON_ROWS = [0, 1, 2] as const;
const EAGER_ROWS = 8;
export const RESULTS_ID = "results";

function Ghost({ row, line, title }: Readonly<{ row: string; line: string; title: string }>) {
  return (
    <div className={`${row} it-ghost`} aria-hidden="true">
      <div className={line}>
        <i />
      </div>
      <div className="it-heading">
        <p className={title}>
          <i />
        </p>
      </div>
    </div>
  );
}

export function Skeleton({
  label,
  row,
  title,
}: Readonly<{ label: string; row: string; title: string }>) {
  return (
    <>
      <span className="vh">{label}</span>
      {SKELETON_ROWS.map((at) => (
        <Ghost key={at} row={row} line="it-meta" title={title} />
      ))}
    </>
  );
}

function GhostItems() {
  return SKELETON_ROWS.map((at) => (
    <li key={at} aria-hidden="true">
      <Ghost row="it" line="it-strip" title="it-title" />
    </li>
  ));
}

function LoadingNote() {
  return <span className="vh">{LOADING_LABEL}</span>;
}

export function LoadingItems() {
  return (
    <>
      <LoadingNote />
      <ol className="items" aria-hidden="true">
        <GhostItems />
      </ol>
    </>
  );
}

export function Notice({
  text,
  action,
  label,
  disabled = false,
}: Readonly<{ text: string | null; action: () => void; label: string; disabled?: boolean }>) {
  return (
    <div className="noresults">
      {text === null ? null : <p>{text}</p>}
      <button type="button" className="btn" disabled={disabled} onClick={action}>
        {label}
      </button>
    </div>
  );
}

export function ListHead({
  label,
  loading = false,
  children,
}: Readonly<{ label: string; loading?: boolean; children: ReactNode }>) {
  return (
    <section className="list-head" data-loading={loading ? true : undefined}>
      <p id={RESULTS_ID} className="results">
        {label}
      </p>
      {children}
    </section>
  );
}

interface RowProps {
  readonly layout: Settings["layout"];
  readonly cardImages: boolean;
  readonly openId: number | null;
  readonly attention: Attention;
  readonly attended: () => void;
  readonly tryAgain: (item: ListItem) => void;
  readonly open: (id: number) => void;
  readonly readerCard: number | null;
}

function ListedRow({
  item,
  sort,
  eager,
  loadedAt,
  shared,
}: Readonly<{
  item: ListItem;
  sort: ItemSort;
  eager: boolean;
  loadedAt: number;
  shared: Readonly<RowProps>;
}>) {
  const row = (
    <ItemRow
      item={item}
      sort={sort}
      now={loadedAt}
      cardImages={shared.cardImages}
      layout={shared.layout}
      eager={eager}
      isOpen={item.id === shared.openId}
      attention={item.id === shared.attention?.id ? shared.attention : null}
      attended={shared.attended}
      tryAgain={shared.tryAgain}
      open={shared.open}
    />
  );

  return item.id === shared.readerCard ? (
    <SharedItem id={item.id} grid={shared.layout === "grid"}>
      {row}
    </SharedItem>
  ) : (
    row
  );
}

function ItemList({
  items,
  sort,
  loadedAt,
  loadingMore,
  rows,
  shared,
}: Readonly<{
  items: ReadonlyArray<ListItem>;
  sort: ItemSort;
  loadedAt: number;
  loadingMore: boolean;
  rows: RefObject<HTMLOListElement | null>;
  shared: Readonly<RowProps>;
}>) {
  return (
    <ol ref={rows} role="list" className="items" aria-labelledby={RESULTS_ID}>
      {items.map((item, index) => (
        <li key={item.id}>
          <ListedRow
            item={item}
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

interface ListBodyProps extends RowProps {
  readonly list: ListState;
  readonly clearAll: () => void;
  readonly clearLabel: string;
  readonly clearable: boolean;
  readonly more: () => void;
}

function LoadedList({
  list,
  more,
  shared,
}: Readonly<{
  list: Extract<ListState, { readonly status: "ready" }>;
  more: ListBodyProps["more"];
  shared: Readonly<RowProps>;
}>) {
  const rows = useRef<HTMLOListElement>(null);

  const waiting = list.next !== null && list.more === "idle";
  const loadingMore = list.next !== null && list.more === "loading";
  const bare = list.items.length === 0;

  useNearEnd(rows, list.items, waiting, more);

  useEffect(() => {
    if (bare && waiting) more();
  }, [bare, more, waiting]);

  return (
    <>
      {bare && !loadingMore ? null : (
        <ItemList
          items={list.items}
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

function NoProvider({ empty }: Readonly<{ empty: boolean }>) {
  return (
    <EmptyState
      heading={empty ? EMPTY_LIST.heading : null}
      line={empty ? EMPTY_LIST.firstRun : EMPTY_LIST.noProvider}
      link="ai-settings"
    />
  );
}

export const ListBody = memo(function ListBody({
  list,
  clearAll,
  clearLabel,
  clearable,
  more,
  ...shared
}: Readonly<ListBodyProps>) {
  const visitor = useViewer() === "visitor";
  if (list.status === "failed") return null;

  if (list.status === "loading") return <LoadingItems />;

  const exhausted = isEmptyResult(list.items.length, list.next);

  if (exhausted && list.counts.total > 0) {
    return <Notice text={null} action={clearAll} label={clearLabel} disabled={!clearable} />;
  }

  const guidance = visitor || list.counts.providerSaved ? null : <NoProvider empty={exhausted} />;
  if (exhausted) {
    return (
      guidance ?? (
        <EmptyState
          heading={EMPTY_LIST.heading}
          demoLine={DEMO_TEXT.library}
          line={EMPTY_LIST.line}
        />
      )
    );
  }

  return (
    <>
      <LoadedList list={list} more={more} shared={shared} />
      {guidance}
    </>
  );
});
