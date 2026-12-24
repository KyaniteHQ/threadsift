import { useMemo, useRef } from "react";
import type { RefObject } from "react";

import { FilterDialog } from "./FilterDialog.tsx";
import { FilterRow } from "./FilterRow.tsx";
import { isEmptyResult, isSearching } from "./filters.ts";
import type { Filtering } from "./Filters.tsx";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { LoadingFilters } from "./LoadingFilters.tsx";
import { SearchField } from "./SearchField.tsx";
import { stylePartsOf } from "./style-parts.ts";
import type { useFilters } from "./use-filters.ts";
import type { PageState } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

type PageFilters = Readonly<ReturnType<typeof useFilters>>;

type Shown = Exclude<PageState, { status: "failed" }>;

function useFiltering(
  state: Shown,
  { filters, choose, clearChosen }: PageFilters,
): Filtering | null {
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
          }
        : null,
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
          <FilterDialog
            filtering={filtering}
            topics
            button={button}
            done={HIGHLIGHTS_PAGE.showFiltered}
          >
            {null}
          </FilterDialog>
        ) : null}
      </div>
      {filtering === null ? (
        <LoadingFilters dialog={filterDialog} filters={page.filters} choose={page.choose} />
      ) : (
        <FilterRow dialog={filterDialog} topics filtering={filtering} button={button} />
      )}
    </div>
  );
}
