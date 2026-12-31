import { SEARCH_MAX } from "../../../src/core/contract/item-contract.ts";
import { searchTerms } from "../../../src/core/contract/search-terms.ts";

export type Filters = Readonly<{ q: string; topic: string | null }>;

export const NO_FILTERS: Filters = { q: "", topic: null };

export function isSearching({ q }: Readonly<Pick<Filters, "q">>): boolean {
  return searchTerms(q).length > 0;
}

export function isFiltered(filters: Filters): boolean {
  return filters.topic !== null || isSearching(filters);
}

export function listedBy(filters: Filters): Filters {
  return isSearching(filters) ? { ...filters, topic: null } : filters;
}

export function isEmptyResult(rows: number, next: string | null): boolean {
  return rows === 0 && next === null;
}

export function queryOf(values: Readonly<Record<string, string | null>>): string {
  const query = new URLSearchParams();

  for (const [name, value] of Object.entries(values)) {
    if (value !== null && value !== "") query.set(name, value);
  }

  const text = query.toString();

  return text === "" ? "" : `?${text}`;
}

export function filtersOf(search: string): Filters {
  const query = new URLSearchParams(search);
  const topic = query.get("topic");

  return {
    q: (query.get("q") ?? "").slice(0, SEARCH_MAX).toWellFormed(),
    topic: topic === "" ? null : topic,
  };
}
