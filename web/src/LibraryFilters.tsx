import type { RefObject } from "react";

import { FilterChips } from "./FilterChips.tsx";
import { FilterDialog } from "./FilterDialog.tsx";
import { FilterPanel } from "./Filters.tsx";
import type { Filtering, TopicControl } from "./Filters.tsx";
import type { ListState } from "./list-state.ts";
import { ListTools } from "./ListTools.tsx";
import { SortSelect } from "./SortSelect.tsx";
import { stylePartsOf } from "./style-parts.ts";
import type { LibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";

function topicControlOf(topicCovers: boolean): TopicControl {
  return topicCovers ? "none" : "choices";
}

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
  const sort = <SortSelect sort={look.settings.sort} pick={look.pick} />;

  return (
    <ListTools view={view}>
      {filterDialog ? (
        <FilterDialog filtering={filtering} topics={topicControlOf(topicCovers)} button={button}>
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
  const topics = topicControlOf(topicCovers);

  if (filtering === null) {
    return list.status === "loading" && !filterDialog ? (
      <div className="rail" data-loading aria-hidden="true" />
    ) : null;
  }

  return filterDialog ? (
    <FilterChips filtering={filtering} topics={!topicCovers} after={button} />
  ) : (
    <div className="rail">
      <FilterPanel topics={topics} filtering={filtering} />
    </div>
  );
}
