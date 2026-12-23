import { useCallback, useEffect, useMemo } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { createCopies } from "./copies.ts";
import type { Copies } from "./copies.ts";
import { useVisitor } from "./database-context.ts";
import { useItemPolling } from "./item-polling.ts";
import { lookUp } from "./item-reads.ts";
import type { Written } from "./item-writes.ts";
import { useLibraryStore } from "./library-store.ts";
import type { Reads } from "./list-reads.ts";
import { processingIds } from "./list-state.ts";
import type { ListState, SetList } from "./list-state.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { useProgressSender } from "./use-progress-sender.ts";

export function useLibraryCopies(
  {
    list,
    setList,
    latest,
  }: Readonly<{ list: ListState; setList: SetList; latest: RefObject<ListState> }>,
  reads: Reads,
  onGone: (id: number) => void,
): Pick<Copies, "confirm"> & { readonly progress: ProgressSender } {
  const copies = useMemo(
    () => createCopies({ latest, setList }, reads, (id) => lookUp(id)),
    [latest, reads, setList],
  );
  const { take } = copies;
  const { draws } = useLibraryStore();

  useEffect(() => draws({ ...copies, reload: reads.reload }), [copies, draws, reads]);

  const progress = useProgressSender(reads.writes, copies, reads.reload);

  const onRead = useCallback(
    (read: Item, written: Written) => {
      take(read, written(read.id) ? "outdated-read" : "read");
    },
    [take],
  );

  useItemPolling(useVisitor() ? "" : processingIds(list), {
    onRead,
    onGone,
    ticket: reads.ticket,
    since: reads.writes.since,
  });

  return { progress, confirm: copies.confirm };
}
