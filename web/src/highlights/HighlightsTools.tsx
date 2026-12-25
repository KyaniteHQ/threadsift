import { useMemo, useRef } from "react";
import type { RefObject } from "react";

import { isEmptyResult, isSearching } from "../base/filters.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { FilterDialog } from "../frame/FilterDialog.tsx";
import { FilterRow } from "../frame/FilterRow.tsx";
import type { Filtering } from "../frame/Filters.tsx";
import { loadingFiltering } from "../frame/loading-filtering.ts";
import { stylePartsOf } from "../frame/style-parts.ts";
import { SearchField } from "../kit/SearchField.tsx";
import type { Look } from "../look/look.ts";
import type { useFilters } from "../store/use-filters.ts";
import type { PageState } from "./use-highlights-page.ts";

type PageFilters = Readonly<ReturnType<typeof useFilters>>;

type Shown = Exclude<PageState, { status: "failed" }>;

function useFiltering(state: Shown, { filters, choose, clearChosen }: PageFilters): Filtering {
  return useMemo(
    () =>
      state.status === "ready"
        ? {
            counts: state.counts,
            filters,
            searching: isSearching(state.query),
            choose,
            clearChosen,
            hasRows: !isEmptyResult(state.entries.length, state.next),
            loading: false,
          }
        : loadingFiltering({ filters, choose, clearChosen }),
    [choose, clearChosen, filters, state],
  );
}

export function HighlightsTools({
  state,
  look,
  field,
  filtering: page,
}: Readonly<{
  state: Shown;
  look: Look;
  field: RefObject<HTMLInputElement | null>;
  filtering: PageFilters;
}>) {
  const button = useRef<HTMLButtonElement>(null);
  const filtering = useFiltering(state, page);
  const { filterDialog } = stylePartsOf(look);

  if (state.status === "ready" && state.counts.total === 0) return null;

  return (
    <div className="hp-tools">
      <div className="tools">
        <SearchField
          value={page.searchText}
          label={HIGHLIGHTS_PAGE.searchLabel}
          placeholder={HIGHLIGHTS_PAGE.searchPlaceholder}
          field={field}
          search={page.search}
        />
        {filterDialog ? (
          <FilterDialog filtering={filtering} button={button} done={HIGHLIGHTS_PAGE.showFiltered}>
            {null}
          </FilterDialog>
        ) : null}
      </div>
      <FilterRow dialog={filterDialog} filtering={filtering} button={button} />
    </div>
  );
}
