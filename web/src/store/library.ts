import { useCallback, useMemo, useState } from "react";

import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isSearching } from "../base/filters.ts";
import { useLatest } from "../base/use-latest.ts";
import type { Copies } from "./copies.ts";
import { useLibraryCopies } from "./library-copies.ts";
import { useLibraryQuery } from "./library-query.ts";
import { useForget, useSave } from "./library-upkeep.ts";
import { useReads } from "./list-reads.ts";
import { withKnown, withOpened, withoutHidden } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { useHidden } from "./use-hidden.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly reloadSearch: () => void;
  readonly confirm: Copies["confirm"];
  readonly forget: (id: number) => void;
  readonly markOpened: (id: number) => void;
}

export function useLibrary(sort: ItemSort) {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const asked = useLibraryQuery(sort);
  const { filters } = asked;
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest);
  const save = useSave(reads, setList);
  const forget = useForget(reads);
  const hidden = useHidden();
  const visible = useMemo(() => withoutHidden(list, (id) => hidden.has(id)), [hidden, list]);
  const confirm = useLibraryCopies({ list: visible, setList, latest }, reads, forget);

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

  const markOpened = useCallback((id: number) => {
    setList((current) => withOpened(current, id));
  }, []);

  return {
    ...asked,
    list: visible,
    held: list.known,
    save,
    forget,
    retry,
    know,
    markOpened,
    reloadList: reads.reload,
    reloadSearch,
    confirm,
    more: reads.more,
  };
}
