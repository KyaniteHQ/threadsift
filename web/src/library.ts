import { useCallback, useState } from "react";

import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { Copies } from "./copies.ts";
import { isSearching } from "./filters.ts";
import { useLibraryCopies } from "./library-copies.ts";
import { useLibraryQuery } from "./library-query.ts";
import { useForget, useRemove, useRowMark, useSave } from "./library-upkeep.ts";
import { useReads } from "./list-reads.ts";
import { withKnown } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { useLatest } from "./use-latest.ts";
import { useShelfReads, useShelvedList } from "./use-shelf.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly reloadSearch: () => void;
  readonly confirm: Copies["confirm"];
  readonly progress: ProgressSender;
  readonly forget: (id: number) => void;
  readonly remove: (id: number, whenGone: () => void) => Promise<void>;
}

export function useLibrary(sort: ItemSort, covered: boolean) {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const asked = useLibraryQuery(sort);
  const { filters } = asked;
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest, covered);
  const save = useSave(reads, setList);
  const remove = useRemove(setList, reads);
  const forget = useForget(setList, reads);
  const { progress, confirm } = useLibraryCopies({ list, setList, latest }, reads, forget);

  useShelfReads(covered);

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
    ...asked,
    list: useShelvedList(list, covered),
    mark: useRowMark(setList),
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
  };
}
