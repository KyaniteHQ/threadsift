import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ItemRead } from "./item-reads.ts";
import type { Origin } from "./item-writes.ts";
import type { Reads } from "./list-reads.ts";
import { knownRow, newerCopy, staleAfter, withCopy } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

export interface Copies {
  readonly take: (copy: Item, origin: Origin) => void;
  readonly confirm: (id: number) => Promise<boolean>;
}

interface Held {
  readonly latest: Readonly<RefObject<ListState>>;
  readonly setList: (change: (now: ListState) => ListState) => void;
}

export function createCopies(
  { latest, setList }: Held,
  reads: Pick<Reads, "refresh" | "restated" | "reload" | "writes">,
  readStatus: (id: number) => Promise<ItemRead | "failed">,
): Copies {
  const take = (copy: Item, origin: Origin): void => {
    const held = knownRow(latest.current, copy.id);
    const row = held === undefined ? copy : newerCopy(held, copy, origin);
    const stale = staleAfter(latest.current, row);

    if (stale !== null) reads.refresh(stale);

    if (held !== undefined) reads.restated(held, row);

    setList((current) => withCopy(current, copy, origin));
  };

  return {
    take,
    confirm: async (id) => {
      await reads.writes.quiet(id);
      const written = reads.writes.since();
      const copy = await readStatus(id);

      if (written(id)) return false;

      if (copy === "gone") reads.reload();
      else if (copy !== "failed") take(copy, "read");

      return true;
    },
  };
}
