import type { RefObject } from "react";

import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import { isFiltered, isSearching } from "./filters.ts";
import { ITEM_HEAD, headLabel } from "./head-label.ts";
import { LayoutToggle } from "./LayoutToggle.tsx";
import { matchedCount } from "./list-counts.ts";
import { countsOf, readFor } from "./list-state.ts";
import type { ListState, Ready } from "./list-state.ts";
import { ListHead } from "./ListBody.tsx";
import { SearchField } from "./SearchField.tsx";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { SortSelect } from "./SortSelect.tsx";
import { LOADING_LABEL, SEARCH_LABEL, SEARCH_PLACEHOLDER } from "./text.ts";

interface ListToolsProps {
  readonly empty: boolean;
  readonly list: ListState;
  readonly field: RefObject<HTMLInputElement | null>;
  readonly searchText: string;
  readonly search: (text: string) => void;
  readonly hint: string | null;
  readonly leave: () => void;
  readonly query: string;
  readonly active: boolean;
  readonly layout: Settings["layout"];
  readonly sort: Settings["sort"];
  readonly pick: (key: SettingKey, id: string) => void;
}

function headText(list: Readonly<Ready>): string {
  if (list.counts.total === 0) return "";

  const { filters } = list;

  const shown = list.next === null ? list.items.length : matchedCount(list.counts, filters);
  const text = isSearching(filters) ? filters.q.trim() : "";

  return headLabel(ITEM_HEAD, { ...list.counts, shown: isFiltered(filters) ? shown : null }, text);
}

function Tools({
  empty,
  list,
  searchText,
  field,
  search,
  hint,
  leave,
  layout,
  sort,
  pick,
  head,
}: Readonly<Omit<ListToolsProps, "query" | "active"> & { head: string }>) {
  const counts = countsOf(list);

  if (empty || (list.status === "failed" && counts === null)) {
    return (
      <div className="search">
        <div className="search-row">
          <LayoutToggle layout={layout} pick={pick} />
        </div>
      </div>
    );
  }

  return (
    <>
      <SearchField
        value={searchText}
        label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
        field={field}
        search={search}
        hint={hint}
        leave={leave}
      >
        <LayoutToggle layout={layout} pick={pick} />
      </SearchField>
      {list.status === "loading" ? (
        <div className="list-head" data-loading aria-hidden="true" />
      ) : (
        <ListHead label={head}>
          <SortSelect sort={sort} pick={pick} />
        </ListHead>
      )}
    </>
  );
}

export function ListTools({ query, active, ...tools }: Readonly<ListToolsProps>) {
  const { list } = tools;
  const head = readFor(list, query) ? headText(list) : null;

  return (
    <>
      <Tools {...tools} head={head ?? (list.status === "ready" ? LOADING_LABEL : "")} />
      <SettledAnnouncement text={head} active={active} />
    </>
  );
}
