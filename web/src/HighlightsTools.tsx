import type { RefObject } from "react";

import { isEmptyResult, isSearching } from "./filters.ts";
import type { useFilters } from "./filters.ts";
import { FilterPane } from "./Filters.tsx";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { SearchField } from "./SearchField.tsx";
import type { PageState } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

export function HighlightsTools({
  state,
  look,
  field,
  filtering,
  leave,
}: Readonly<{
  state: PageState;
  look: Look;
  field: RefObject<HTMLInputElement | null>;
  filtering: Readonly<ReturnType<typeof useFilters>>;
  leave: () => void;
}>) {
  if (state.status === "failed" || (state.status === "ready" && state.counts.total === 0)) {
    return null;
  }

  return (
    <>
      <SearchField
        value={filtering.searchText}
        label={HIGHLIGHTS_PAGE.searchLabel}
        placeholder={HIGHLIGHTS_PAGE.searchPlaceholder}
        field={field}
        search={filtering.search}
        hint={null}
        leave={leave}
      />
      <div
        className="filters-slot"
        data-loading={state.status === "loading" ? true : undefined}
        aria-hidden={state.status === "loading" ? true : undefined}
      >
        {state.status === "ready" ? (
          <FilterPane
            counts={state.counts}
            filters={filtering.filters}
            searching={isSearching(state.query)}
            collapsible={look.narrow}
            bar
            choose={filtering.choose}
            clearChosen={filtering.clearChosen}
            hasRows={!isEmptyResult(state.entries.length, state.next)}
          />
        ) : null}
      </div>
    </>
  );
}
