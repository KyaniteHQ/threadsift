import { chosenCount, isSearching } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { answeredFilters, hasRows, readFor } from "./list-state.ts";
import { ListBody, LoadingItems } from "./ListBody.tsx";
import { ListTools } from "./ListTools.tsx";
import { PaneSplitOf } from "./PaneSplit.tsx";
import type { ListPanes } from "./PaneSplit.tsx";
import { HINT_LIST } from "./reader-text.ts";
import { RetryNotice } from "./RetryRegions.tsx";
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
  id,
}: Readonly<{ view: LibraryView; look: Look; openId: number | null; id: string }>) {
  const { library, actions, side, listPane } = view;
  const current = readFor(library.list, library.query);

  return (
    <main
      ref={listPane}
      id={id}
      className="list"
      tabIndex={-1}
      aria-busy={!current && library.list.status !== "failed"}
    >
      <RetryNotice failed={actions.lookupFailed} text={LOAD_FAILED} action={actions.lookAgain} />
      <RetryNotice
        failed={
          library.list.status === "failed" ||
          (library.list.status === "ready" && library.list.more === "reload-failed")
        }
        text={LOAD_FAILED}
        action={library.list.status === "ready" ? library.reloadList : actions.retryAndKeepPlace}
      />
      <ListBody
        list={library.list}
        cardImages={look.settings.images === "on"}
        layout={look.settings.layout}
        openId={openId}
        attention={actions.attention}
        attended={actions.attended}
        tryAgain={actions.tryAgain}
        clearAll={view.clearAll}
        clearLabel={clearLabelOf(answeredFilters(library.list, library.filters))}
        clearable={current}
        open={side.reader.open}
        readerCard={side.reader.readerCard}
        more={library.more}
      />
    </main>
  );
}

function LibrarySide({
  view,
  look,
  arrived,
  id,
}: Readonly<{ view: LibraryView; look: Look; arrived: boolean; id: string }>) {
  const { library, side } = view;

  return (
    <Sidebar
      id={id}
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
      open={side.reader.open}
    />
  );
}

export function ListColumn({
  view,
  look,
  arrived,
  openId,
  panes,
}: Readonly<{
  view: LibraryView;
  look: Look;
  arrived: boolean;
  openId: number | null;
  panes: ListPanes;
}>) {
  const { library, side, covered, openItem, searchField } = view;

  return (
    <div className="bg" inert={covered}>
      <LibrarySide view={view} look={look} arrived={arrived} id={panes.ids.rail} />
      <PaneSplitOf panes={panes} pane="rail" />
      <ListTools
        empty={view.empty}
        list={library.list}
        query={library.query}
        active={!covered}
        field={searchField}
        searchText={library.searchText}
        search={library.search}
        hint={
          look.reader !== "pane" || (openItem !== null && side.reader.hintInBar) ? null : HINT_LIST
        }
        leave={side.leaveSearch}
        layout={look.settings.layout}
        sort={look.settings.sort}
        pick={look.pick}
      />
      <LibraryList view={view} look={look} openId={openId} id={panes.ids.list} />
      <PaneSplitOf panes={panes} pane="list" />
    </div>
  );
}
