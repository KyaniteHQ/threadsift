import { useCallback, useMemo, useState } from "react";

import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isSearching } from "../base/filters.ts";
import { useLatest } from "../base/use-latest.ts";
import type { Copies } from "./copies.ts";
import { useLibraryCopies } from "./library-copies.ts";
import { useLibraryQuery } from "./library-query.ts";
import { useForget, useRowMark, useSave } from "./library-upkeep.ts";
import { useReads } from "./list-reads.ts";
import { withKnown, withoutHidden } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { useHidden } from "./use-hidden.ts";
import { useShelfReads, useShelvedList } from "./use-shelf.ts";

export interface Writes {
  readonly reloadList: () => void;
  readonly reloadSearch: () => void;
  readonly confirm: Copies["confirm"];
  readonly progress: ProgressSender;
  readonly forget: (id: number) => void;
}

export function useLibrary(sort: ItemSort, covered: boolean) {
  const [list, setList] = useState<ListState>({ status: "loading", known: [] });
  const asked = useLibraryQuery(sort);
  const { filters } = asked;
  const latest = useLatest(list);
  const reads = useReads(setList, filters, latest, covered);
  const save = useSave(reads, setList);
  const forget = useForget(reads);
  const hidden = useHidden();
  const visible = useMemo(() => withoutHidden(list, (id) => hidden.has(id)), [hidden, list]);
  const { progress, confirm } = useLibraryCopies({ list: visible, setList, latest }, reads, forget);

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
    list: useShelvedList(visible, covered),
    held: list.known,
    mark: useRowMark(setList),
    save,
    progress,
    forget,
    retry,
    know,
    reloadList: reads.reload,
    reloadSearch,
    confirm,
    more: reads.more,
  };
}
