import { useMemo } from "react";
import type { RefObject } from "react";

import { isEmptyResult, isSearching } from "./filters.ts";
import { FilterPanel, FoldedFilters } from "./Filters.tsx";
import type { Filtering } from "./Filters.tsx";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { SearchField } from "./SearchField.tsx";
import type { useFilters } from "./use-filters.ts";
import type { PageState, Ready } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

type LibraryFilters = Readonly<ReturnType<typeof useFilters>>;

function HighlightsFilters({
  state,
  look,
  filtering,
}: Readonly<{ state: Ready; look: Look; filtering: LibraryFilters }>) {
  const { filters, choose, clearChosen } = filtering;

  const panel = useMemo(
    (): Filtering => ({
      counts: state.counts,
      filters,
      searching: isSearching(state.query),
      choose,
      clearChosen,
      hasRows: !isEmptyResult(state.entries.length, state.next),
    }),
    [choose, clearChosen, filters, state],
  );

  return look.narrow ? (
    <FoldedFilters filtering={panel} />
  ) : (
    <FilterPanel topics="select" filtering={panel} />
  );
}

export function HighlightsTools({
  state,
  look,
  field,
  filtering,
}: Readonly<{
  state: Exclude<PageState, { status: "failed" }>;
  look: Look;
  field: RefObject<HTMLInputElement | null>;
  filtering: LibraryFilters;
}>) {
  if (state.status === "ready" && state.counts.total === 0) return null;

  return (
    <>
      <SearchField
        value={filtering.searchText}
        label={HIGHLIGHTS_PAGE.searchLabel}
        placeholder={HIGHLIGHTS_PAGE.searchPlaceholder}
        field={field}
        search={filtering.search}
      />
      <div
        className="filters-slot"
        data-loading={state.status === "loading" ? true : undefined}
        aria-hidden={state.status === "loading" ? true : undefined}
      >
        {state.status === "ready" ? (
          <HighlightsFilters state={state} look={look} filtering={filtering} />
        ) : null}
      </div>
    </>
  );
}
