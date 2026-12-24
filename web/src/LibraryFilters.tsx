import type { RefObject } from "react";

import { FilterDialog } from "./FilterDialog.tsx";
import { FilterRow } from "./FilterRow.tsx";
import type { Filtering } from "./Filters.tsx";
import type { ListState } from "./list-state.ts";
import { ListTools } from "./ListTools.tsx";
import { loadingFiltering } from "./loading-filtering.ts";
import { SortSelect } from "./SortSelect.tsx";
import { stylePartsOf } from "./style-parts.ts";
import type { LibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";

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
  const { filterDialog, topicCovers } = stylePartsOf(look);
  const { library } = view;
  const known = filtering ?? (library.list.status === "loading" ? loadingFiltering(library) : null);
  const sort = <SortSelect sort={look.settings.sort} pick={look.pick} />;

  return (
    <ListTools view={view}>
      {filterDialog ? (
        <FilterDialog filtering={known} topics={!topicCovers} button={button}>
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
  const { filterDialog, topicCovers } = stylePartsOf(look);

  if (filtering === null) {
    return list.status === "loading" && !filterDialog ? (
      <div className="rail" data-loading aria-hidden="true" />
    ) : null;
  }

  return (
    <FilterRow dialog={filterDialog} topics={!topicCovers} filtering={filtering} button={button} />
  );
}
