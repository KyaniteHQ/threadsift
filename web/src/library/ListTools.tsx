import { useMemo } from "react";
import type { ComponentProps, ReactNode } from "react";

import { isSearching } from "../base/filters.ts";
import { LOADING_LABEL, SEARCH_LABEL, SEARCH_PLACEHOLDER } from "../base/text.ts";
import { itemsHeadText } from "../frame/head-label.ts";
import { RESULTS_ID } from "../frame/ListParts.tsx";
import { SearchField } from "../kit/SearchField.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { readFor } from "../store/list-state.ts";
import type { LibraryView } from "./use-library-view.ts";
import { ViewLinks } from "./ViewLinks.tsx";

function Tools({
  view: { library, searchField },
  head,
  children,
}: Readonly<{ view: LibraryView; head: string; children: ReactNode }>) {
  const { chosen, searchText, search } = library;
  const typed = useMemo(() => ({ ...chosen, q: searchText }), [chosen, searchText]);

  return (
    <div className="tools">
      <SearchField
        value={searchText}
        label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
        field={searchField}
        shortcut="Control+K Meta+K"
        search={search}
      />
      <p id={RESULTS_ID} className="vh">
        {head}
      </p>
      {isSearching(typed) ? null : <ViewLinks filters={typed} />}
      {children}
    </div>
  );
}

export function ListTools({
  view,
  children,
}: Pick<ComponentProps<typeof Tools>, "view" | "children">) {
  const { list, query } = view.library;
  const head = readFor(list, query) ? itemsHeadText(list) : null;
  const unread = list.status === "failed" && (view.counts?.total ?? 0) === 0;
  const shown = !view.empty && !unread;

  return (
    <>
      {shown ? (
        <Tools view={view} head={head ?? (list.status === "ready" ? LOADING_LABEL : "")}>
          {children}
        </Tools>
      ) : null}
      <SettledAnnouncement text={head} active={!view.covered} />
    </>
  );
}
