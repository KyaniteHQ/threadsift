import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { ListQuery } from "../base/filters.ts";
import { usePaged } from "../base/list-paging.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { regenerateDigest, saveLink } from "./api.ts";
import type { SaveResult, SaveTarget } from "./api.ts";
import { useItemPolling } from "./item-polling.ts";
import { KNOWN } from "./known-items.ts";
import { useLibraryQuery } from "./library-query.ts";
import { useLibraryStore } from "./library-store.ts";
import { rowsOf, withoutHidden } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { detailQuery, listQuery } from "./queries.ts";
import { useHidden } from "./use-hidden.ts";

const NONE: ReadonlyArray<Item> = [];

function useList(filters: ListQuery) {
  const { data: known = NONE } = useQuery(KNOWN);
  const read = useInfiniteQuery(listQuery(filters));
  const { pages, next, more, loadMore } = usePaged(read);
  const [counts, setCounts] = useState<FilterCounts | null>(null);
  const rows = useMemo(() => rowsOf(pages, known), [known, pages]);
  const { isError } = read;

  const list = useMemo((): ListState => {
    const head = pages[0]?.head ?? null;

    if (head !== null) {
      return { ...head, status: "ready", known, items: rows, undrawn: [], next, more };
    }

    return isError ? { status: "failed", known, counts } : { status: "loading", known };
  }, [counts, isError, known, more, next, pages, rows]);

  if (list.status === "ready" && list.counts !== counts) setCounts(list.counts);

  return { list, more: loadMore };
}

function useSave() {
  const database = useLoadedDatabase();
  const { items } = useLibraryStore();

  return useCallback(
    async (target: SaveTarget): Promise<SaveResult> => {
      const result =
        target.kind === "paste"
          ? await saveLink(target)
          : await regenerateDigest(target.id, database);

      if (result.kind === "item") items.saved(result.item, result.change === "added");

      return result;
    },
    [database, items],
  );
}

export function useLibrary(sort: ItemSort) {
  const asked = useLibraryQuery(sort);
  const { list, more } = useList(asked.filters);
  const hidden = useHidden();
  const visible = useMemo(() => withoutHidden(list, (id) => hidden.has(id)), [hidden, list]);

  useItemPolling(useVisitor() ? NONE : visible.known);

  return {
    ...asked,
    list: visible,
    held: list.known,
    save: useSave(),
    more,
  };
}

export function useDetailAhead(openId: number | null): void {
  const { noteWrites } = useLibraryStore();

  useQuery({
    ...detailQuery(openId ?? 0, noteWrites.quiet),
    enabled: openId !== null,
    notifyOnChangeProps: [],
  });
}
