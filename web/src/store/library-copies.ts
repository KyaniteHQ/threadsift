import { useEffect, useMemo } from "react";
import type { RefObject } from "react";

import { useVisitor } from "../data/database-context.ts";
import { createCopies } from "./copies.ts";
import type { Copies } from "./copies.ts";
import { useItemPolling } from "./item-polling.ts";
import { useLibraryStore } from "./library-store.ts";
import { processingIds } from "./list-state.ts";
import type { ListState, Reads, SetList } from "./list-state.ts";

export function useLibraryCopies(
  {
    list,
    setList,
    latest,
  }: Readonly<{ list: ListState; setList: SetList; latest: RefObject<ListState> }>,
  reads: Reads,
  onGone: (id: number) => void,
): Copies["confirm"] {
  const { take, confirm } = useMemo(
    () => createCopies({ latest, setList }, reads),
    [latest, reads, setList],
  );
  const { draws } = useLibraryStore();

  useEffect(() => draws({ take, reload: reads.reload }), [take, draws, reads]);

  useItemPolling(useVisitor() ? "" : processingIds(list), {
    onRead: take,
    onGone,
    ticket: reads.ticket,
  });

  return confirm;
}
