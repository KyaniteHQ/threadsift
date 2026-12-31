import { useCallback, useMemo } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { isSearching } from "../base/filters.ts";
import { DEMO_TEXT, EMPTY_LIBRARY, LIBRARY_LINK } from "../base/text.ts";
import { useVisitor } from "../data/database-context.ts";
import { ContentColumn } from "../frame/ContentColumn.tsx";
import { PAGE_CLASS, PANE_CLASS } from "../frame/layout-class.ts";
import { BarFrame, TopBar } from "../frame/TopBar.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import type { Look } from "../look/look.ts";
import { EmptyBox } from "../paste/Box.tsx";
import { saveLineOf } from "../paste/save-line.ts";
import { useKeptItemFocus } from "../store/item-focus.ts";
import { readFor } from "../store/list-state.ts";
import { Ghosts, List, resultsName } from "./List.tsx";
import { Notices } from "./Notices.tsx";
import { SkipButton } from "./SkipButton.tsx";
import { Topics } from "./Topics.tsx";
import { useLibraryPaste } from "./use-library-paste.ts";
import type { LibraryView } from "./use-library-view.ts";

const NO_TOPICS: ReadonlyArray<never> = [];

function EmptyLibrary() {
  return (
    <ContentColumn>
      <h2 className="max-w-form pt-8 font-display text-h2 leading-row font-title tracking-row">
        {useVisitor() ? DEMO_TEXT.library : EMPTY_LIBRARY}
      </h2>
    </ContentColumn>
  );
}

function useSearch({ searchText, search }: LibraryView["library"]) {
  return useMemo(
    () => ({ text: searchText, change: search, submit: NOTHING }),
    [search, searchText],
  );
}

export function LibraryPage({
  view,
  look,
  arrived,
}: Readonly<{ view: LibraryView; look: Look; arrived: boolean }>) {
  const { library, actions, reader, covered, counts, empty, listPane } = view;
  const { list, chosen, search: find } = library;
  const { attention, attended, tryAgain } = actions;
  const links = useLibraryPaste(view, arrived);
  const search = useSearch(library);
  const searching = !empty && isSearching({ q: library.searchText });
  const focus = useKeptItemFocus(listPane);
  const { field, shown } = links.paste;

  const clear = useCallback(() => {
    find("");
    field.current?.focus();
  }, [field, find]);

  return (
    <div className={covered ? `${PANE_CLASS} invisible` : PANE_CLASS} inert={covered}>
      <SkipButton pane={listPane} />
      <TopBar paste={links.paste} search={search} covered={covered} />
      <main
        {...focus}
        ref={listPane}
        className={`${PAGE_CLASS} pb-20 outline-none`}
        tabIndex={-1}
        aria-busy={!readFor(list, library.query) && list.status !== "failed"}
      >
        <h1 className="sr-only">{LIBRARY_LINK}</h1>
        <Notices view={view} links={links} searching={searching} />
        {empty ? (
          <EmptyLibrary />
        ) : (
          <>
            {list.status === "failed" && counts === null ? null : (
              <ContentColumn>
                <Topics
                  topics={counts?.topics ?? NO_TOPICS}
                  current={chosen.topic}
                  searching={searching}
                />
              </ContentColumn>
            )}
            <List
              list={list}
              more={library.more}
              clear={clear}
              cardImages={look.settings.images === "on"}
              attention={attention}
              attended={attended}
              tryAgain={tryAgain}
              open={reader.open}
            />
          </>
        )}
      </main>
      <SettledAnnouncement text={shown === null ? null : saveLineOf(shown).title} />
      <SettledAnnouncement text={list.status === "ready" ? resultsName(list) : null} />
    </div>
  );
}

export function LoadingLibrary() {
  return (
    <div className={PANE_CLASS}>
      <BarFrame>
        <EmptyBox />
      </BarFrame>
      <main className={PAGE_CLASS} aria-busy="true">
        <div className="mt-1 h-11 md:mt-0" />
        <Ghosts />
      </main>
    </div>
  );
}
