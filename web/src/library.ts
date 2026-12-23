import { useCallback, useMemo, useState } from "react";

import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { regenerateDigest, saveLink } from "./api.ts";
import type { SaveTarget, SaveResult } from "./api.ts";
import type { Copies } from "./copies.ts";
import { useLoadedDatabase } from "./database-context.ts";
import { isSearching, listQuery, queryOf } from "./filters.ts";
import type { ListQuery } from "./filters.ts";
import { useLibraryCopies } from "./library-copies.ts";
import { useForget, useRemove } from "./library-upkeep.ts";
import { useReads } from "./list-reads.ts";
import type { Reads } from "./list-reads.ts";
import { withKnown } from "./list-state.ts";
import type { ListState, SetList } from "./list-state.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { useFilters } from "./use-filters.ts";
import { useLatest } from "./use-latest.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly reloadSearch: () => void;
  readonly confirm: Copies["confirm"];
  readonly progress: ProgressSender;
  readonly forget: (id: number) => void;
  readonly remove: (id: number, whenGone: () => void) => Promise<void>;
}

function useSave(reads: Reads, setList: SetList) {
  const database = useLoadedDatabase();

  return useCallback(
    async (target: SaveTarget): Promise<SaveResult> => {
      const result =
        target.kind === "paste"
          ? await saveLink(target.url)
          : await regenerateDigest(target.id, database);

      if (result.kind !== "item") return result;

      setList((current) =>
        withKnown(current, result.item, result.change === "added" ? "new" : "known"),
      );
      reads.reload();

      return result;
    },
    [database, reads, setList],
  );
}

export function useLibrary(sort: ItemSort, covered: boolean) {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const { filters: chosen, ...changes } = useFilters();
  const filters = useMemo<ListQuery>(() => listQuery(chosen, sort), [chosen, sort]);
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest, covered);
  const save = useSave(reads, setList);
  const remove = useRemove(setList, reads);
  const forget = useForget(setList, reads);
  const { progress, confirm } = useLibraryCopies({ list, setList, latest }, reads, forget);

  const searching = useLatest(isSearching(filters));
  const reloadSearch = useCallback(() => {
    if (searching.current) reads.reload();
  }, [reads, searching]);

  const retry = useCallback(() => {
    setList((current) => ({ status: "loading", known: current.known }));
    reads.reload();
  }, [reads]);

  const know = useCallback((item: Readonly<Item>) => {
    setList((current) => withKnown(current, item));
  }, []);

  return {
    list,
    filters,
    save,
    progress,
    remove,
    forget,
    retry,
    know,
    reloadList: reads.reload,
    reloadSearch,
    confirm,
    more: reads.more,
    ...changes,
    query: queryOf(filters),
  };
}
