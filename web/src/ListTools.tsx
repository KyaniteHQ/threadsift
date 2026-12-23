import { useMemo } from "react";
import type { RefObject } from "react";

import type { SettingKey, Settings } from "../../design/system/settings-table.ts";
import type { Filters } from "./filters.ts";
import { itemsHeadText } from "./head-label.ts";
import { countsOf, readFor } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { RESULTS_ID } from "./ListParts.tsx";
import { SearchField } from "./SearchField.tsx";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { SortSelect } from "./SortSelect.tsx";
import { LOADING_LABEL, SEARCH_LABEL, SEARCH_PLACEHOLDER } from "./text.ts";
import { ViewLinks } from "./ViewLinks.tsx";

interface ListToolsProps {
  readonly empty: boolean;
  readonly list: ListState;
  readonly field: RefObject<HTMLInputElement | null>;
  readonly searchText: string;
  readonly search: (text: string) => void;
  readonly chosen: Filters;
  readonly query: string;
  readonly active: boolean;
  readonly sort: Settings["sort"];
  readonly pick: (key: SettingKey, id: string) => void;
}

function Tools({
  empty,
  list,
  searchText,
  field,
  search,
  chosen,
  sort,
  pick,
  head,
}: Readonly<Omit<ListToolsProps, "query" | "active"> & { head: string }>) {
  const counts = countsOf(list);
  const typed = useMemo(() => ({ ...chosen, q: searchText }), [chosen, searchText]);

  if (empty || (list.status === "failed" && counts === null)) return null;

  return (
    <>
      <SearchField
        value={searchText}
        label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
        field={field}
        search={search}
      />
      <section className="list-head" data-loading={list.status === "loading" ? true : undefined}>
        <p id={RESULTS_ID} className="vh">
          {head}
        </p>
        <ViewLinks filters={typed} />
        <SortSelect sort={sort} pick={pick} />
      </section>
    </>
  );
}

export function ListTools({ query, active, ...tools }: Readonly<ListToolsProps>) {
  const { list } = tools;
  const head = readFor(list, query) ? itemsHeadText(list) : null;

  return (
    <>
      <Tools {...tools} head={head ?? (list.status === "ready" ? LOADING_LABEL : "")} />
      <SettledAnnouncement text={head} active={active} />
    </>
  );
}
