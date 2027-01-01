import type { RefObject } from "react";

import { isSearching } from "../base/filters.ts";
import { FilterDialog } from "../frame/FilterDialog.tsx";
import { FilterRow } from "../frame/FilterRow.tsx";
import type { Filtering } from "../frame/Filters.tsx";
import { loadingFiltering } from "../frame/loading-filtering.ts";
import { stylePartsOf } from "../frame/style-parts.ts";
import type { Look } from "../look/look.ts";
import type { ListState } from "../store/list-state.ts";
import { ListTools } from "./ListTools.tsx";
import { SortSelect } from "./SortSelect.tsx";
import type { LibraryView } from "./use-library-view.ts";

export function LibraryTools({
  view,
  look,
  filtering,
  button,
}: Readonly<{
  view: LibraryView;
  look: Look;
  filtering: Filtering | null;
  button: RefObject<HTMLButtonElement | null>;
}>) {
  const { filterDialog } = stylePartsOf(look);
  const { library } = view;
  const known = filtering ?? (library.list.status === "loading" ? loadingFiltering(library) : null);
  const sort = isSearching(library.filters) ? null : (
    <SortSelect sort={look.settings.sort} labelHidden={!look.single} pick={look.pick} />
  );

  return (
    <ListTools view={view}>
      {filterDialog ? (
        <FilterDialog filtering={known} button={button}>
          {look.single ? sort : null}
        </FilterDialog>
      ) : null}
      {look.single ? null : sort}
    </ListTools>
  );
}

export function FilterRail({
  look,
  list,
  filtering,
  button,
}: Readonly<{
  look: Look;
  list: ListState;
  filtering: Filtering | null;
  button: RefObject<HTMLButtonElement | null>;
}>) {
  const { filterDialog } = stylePartsOf(look);

  if (filtering === null) {
    return list.status === "loading" && !filterDialog ? (
      <div className="rail" data-loading aria-hidden="true" />
    ) : null;
  }

  return <FilterRow dialog={filterDialog} filtering={filtering} button={button} />;
}
