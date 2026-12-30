import {
  DEFAULT_SORT,
  ITEM_VIEWS,
  SEARCH_MAX,
  SOURCES,
} from "../../../src/core/contract/item-contract.ts";
import type { ItemSort, ItemView, Source } from "../../../src/core/contract/item-contract.ts";
import { searchTerms } from "../../../src/core/contract/search-terms.ts";

export interface Filters {
  readonly view: ItemView | null;
  readonly q: string;
  readonly source: Source | null;
  readonly topic: string | null;
  readonly tag: string | null;
}

export interface ListQuery extends Filters {
  readonly view: ItemView;
  readonly sort: ItemSort;
}

export type Choice =
  | { readonly facet: "source"; readonly value: Source | null }
  | { readonly facet: "topic" | "tag"; readonly value: string | null };

export const NO_FILTERS: Filters = { view: null, q: "", source: null, topic: null, tag: null };

const LIBRARY_VIEW: ItemView = "to-read";

export function viewOf({ view }: Readonly<Pick<Filters, "view">>): ItemView {
  return view ?? LIBRARY_VIEW;
}

export function listQueryOf(filters: Readonly<Filters>, sort: ItemSort): ListQuery {
  return isSearching(filters)
    ? { ...filters, view: "all", sort: DEFAULT_SORT }
    : { ...filters, view: viewOf(filters), sort };
}

export function inView({ q, source, topic, tag }: Readonly<Filters>, view: ItemView): Filters {
  return { view: view === LIBRARY_VIEW ? null : view, q, source, topic, tag };
}

export function chosenCount({ source, topic, tag }: Readonly<Filters>): number {
  return [source, topic, tag].filter((value) => value !== null).length;
}

export function isSearching({ q }: Readonly<Filters>): boolean {
  return searchTerms(q).length > 0;
}

export function isEmptyResult(rows: number, next: string | null): boolean {
  return rows === 0 && next === null;
}

export function isFiltered(filters: Readonly<Filters>): boolean {
  return chosenCount(filters) > 0 || isSearching(filters);
}

export function withChoice(filters: Readonly<Filters>, choice: Readonly<Choice>): Filters {
  switch (choice.facet) {
    case "source":
      return { ...filters, source: choice.value };
    case "topic":
      return { ...filters, topic: choice.value };
    case "tag":
      return { ...filters, tag: choice.value };
    default:
      return choice satisfies never;
  }
}

export function queryOf(
  filters: Readonly<Filters | ListQuery>,
  cursor: string | null = null,
): string {
  const query = new URLSearchParams();

  for (const [name, value] of Object.entries(filters)) {
    if (value !== null && value !== "") query.set(name, value);
  }

  if (cursor !== null) query.set("cursor", cursor);

  const text = query.toString();

  return text === "" ? "" : `?${text}`;
}

function nameIn(query: Readonly<Pick<URLSearchParams, "get">>, name: string): string | null {
  const value = query.get(name);

  return value === "" ? null : value;
}

export function filtersOf(search: string): Filters {
  const query = new URLSearchParams(search);

  const asked = {
    view: null,
    q: (query.get("q") ?? "").slice(0, SEARCH_MAX).toWellFormed(),
    source: SOURCES.find((each) => each === query.get("source")) ?? null,
    topic: nameIn(query, "topic"),
    tag: nameIn(query, "tag"),
  };

  return inView(asked, ITEM_VIEWS.find((each) => each === query.get("view")) ?? LIBRARY_VIEW);
}
