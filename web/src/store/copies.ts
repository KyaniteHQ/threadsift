import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { lookUp } from "./item-reads.ts";
import { knownRow, newerCopy, staleAfter, withCopy } from "./list-state.ts";
import type { ListState, Reads } from "./list-state.ts";

export interface Copies {
  readonly take: (copy: Item) => void;
  readonly confirm: (id: number) => Promise<void>;
}

interface Held {
  readonly latest: Readonly<RefObject<ListState>>;
  readonly setList: (change: (now: ListState) => ListState) => void;
}

export function createCopies(
  { latest, setList }: Held,
  reads: Pick<Reads, "refresh" | "reload">,
): Copies {
  const take = (copy: Item): void => {
    const held = knownRow(latest.current, copy.id);
    const stale = staleAfter(latest.current, held === undefined ? copy : newerCopy(held, copy));

    if (stale !== null) reads.refresh(stale);

    setList((current) => withCopy(current, copy));
  };

  return {
    take,
    confirm: async (id) => {
      const copy = await lookUp(id);

      if (copy === "gone") reads.reload();
      else if (copy !== "failed") take(copy);
    },
  };
}
