import { chosenCount, isSearching } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { useKeptItemFocus } from "./item-focus.ts";
import { answeredFilters, hasRows, readFor } from "./list-state.ts";
import { ListBody } from "./ListBody.tsx";
import { LoadingItems } from "./ListParts.tsx";
import { ListTools } from "./ListTools.tsx";
import { RetryNotice } from "./RetryRegions.tsx";
import { Shelf } from "./Shelf.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { CLEAR_ALL, CLEAR_FILTERS, CLEAR_SEARCH, LOAD_FAILED } from "./text.ts";
import type { LibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";

function clearLabelOf(filters: Readonly<Filters>): string {
  if (chosenCount(filters) === 0) return CLEAR_SEARCH;

  return isSearching(filters) ? CLEAR_ALL : CLEAR_FILTERS;
}

export function LoadingList() {
  return (
    <div className="lib">
      <main className="list" aria-busy="true">
        <LoadingItems />
      </main>
    </div>
  );
}

function LibraryList({
  view,
  look,
  openId,
}: Readonly<{ view: LibraryView; look: Look; openId: number | null }>) {
  const { library, actions, reader, listPane } = view;
  const current = readFor(library.list, library.query);
  const focus = useKeptItemFocus(listPane);

  return (
    <main
      {...focus}
      ref={listPane}
      className="list"
      tabIndex={-1}
      aria-busy={!current && library.list.status !== "failed"}
    >
      <RetryNotice
        failed={
          library.list.status === "failed" ||
          (library.list.status === "ready" && library.list.more === "reload-failed")
        }
        text={LOAD_FAILED}
        action={library.list.status === "ready" ? library.reloadList : actions.retryAndKeepPlace}
      />
      <Shelf list={library.list} />
      <ListBody
        list={library.list}
        cardImages={look.settings.images === "on"}
        openId={openId}
        attention={actions.attention}
        attended={actions.attended}
        tryAgain={actions.tryAgain}
        clearAll={view.clearAll}
        clearLabel={clearLabelOf(answeredFilters(library.list, library.filters))}
        clearable={current}
        open={reader.open}
        readerCard={reader.readerCard}
        more={library.more}
        mark={library.mark}
      />
    </main>
  );
}

function LibrarySide({
  view,
  look,
  arrived,
}: Readonly<{ view: LibraryView; look: Look; arrived: boolean }>) {
  const { library, reader } = view;

  return (
    <Sidebar
      look={look}
      counts={view.counts}
      loading={library.list.status === "loading" && !view.empty}
      filters={library.filters}
      searching={isSearching(answeredFilters(library.list, library.filters))}
      choose={library.choose}
      clearChosen={library.clearChosen}
      hasRows={hasRows(library.list)}
      save={view.actions.saveAndShow}
      focusOnMount={arrived}
      items={library.list.known}
      queue={view.actions.queue}
      open={reader.open}
    />
  );
}

export function ListColumn({
  view,
  look,
  arrived,
  openId,
}: Readonly<{
  view: LibraryView;
  look: Look;
  arrived: boolean;
  openId: number | null;
}>) {
  const { library, covered, searchField } = view;

  return (
    <div className="bg" inert={covered}>
      <LibrarySide view={view} look={look} arrived={arrived} />
      <ListTools
        empty={view.empty}
        list={library.list}
        query={library.query}
        active={!covered}
        field={searchField}
        searchText={library.searchText}
        search={library.search}
        chosen={library.chosen}
        sort={look.settings.sort}
        pick={look.pick}
      />
      <LibraryList view={view} look={look} openId={openId} />
    </div>
  );
}
