import { useMemo, useRef } from "react";

import { chosenCount, isSearching } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { CLEAR_ALL, CLEAR_FILTERS, CLEAR_SEARCH } from "../base/text.ts";
import { stylePartsOf } from "../frame/style-parts.ts";
import type { Look } from "../look/look.ts";
import { answeredFilters, drawnRows, knownRow, readFor } from "../store/list-state.ts";
import type { RowProps } from "./ItemGroups.tsx";
import { useFiltering } from "./library-filtering.ts";
import { FilterRail, LibraryTools } from "./LibraryFilters.tsx";
import { ListBody } from "./ListBody.tsx";
import type { LibraryView } from "./use-library-view.ts";
import { WallPeek } from "./WallPeek.tsx";

function clearLabelOf(filters: Readonly<Filters>): string {
  if (chosenCount(filters) === 0) return CLEAR_SEARCH;

  return isSearching(filters) ? CLEAR_ALL : CLEAR_FILTERS;
}

function useRowProps({ actions, reader }: LibraryView, look: Look, openId: number | null) {
  const { attention, attended, tryAgain } = actions;
  const { open } = reader;
  const cardImages = look.settings.images === "on";
  const pressed = useMemo(() => ({ attended, tryAgain, open }), [attended, open, tryAgain]);

  return useMemo<RowProps>(
    () => ({ cardImages, openId, attention, actions: pressed }),
    [attention, cardImages, openId, pressed],
  );
}

export function LibraryContents({
  view,
  look,
  openId,
}: Readonly<{ view: LibraryView; look: Look; openId: number | null }>) {
  const { library } = view;
  const { list } = library;
  const filtering = useFiltering(view);
  const shared = useRowProps(view, look, openId);
  const filterButton = useRef<HTMLButtonElement>(null);
  const { peek, railLast } = stylePartsOf(look);

  const rail = (
    <FilterRail key="rail" look={look} list={list} filtering={filtering} button={filterButton} />
  );

  const body = (
    <ListBody
      key="list"
      list={list}
      shared={shared}
      clearAll={view.clearAll}
      clearLabel={clearLabelOf(answeredFilters(list, library.filters))}
      clearable={readFor(list, library.query)}
      more={library.more}
    />
  );

  return (
    <>
      {peek && list.status === "ready" ? (
        <WallPeek
          items={list.known}
          resting={drawnRows(list).find(({ id }) => knownRow(list, id) !== undefined) ?? null}
          cardImages={shared.cardImages}
          pane={view.listPane}
        />
      ) : null}
      <LibraryTools view={view} look={look} filtering={filtering} button={filterButton} />
      <div key={list.status === "loading" ? "ghost" : "list"} className="lib-body">
        {railLast ? [body, rail] : [rail, body]}
      </div>
    </>
  );
}
