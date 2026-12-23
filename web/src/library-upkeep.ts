import { useCallback } from "react";
import { flushSync } from "react-dom";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { pathOf } from "./address.ts";
import { regenerateDigest, removeItem, saveLink } from "./api.ts";
import type { SaveResult, SaveTarget } from "./api.ts";
import { useLoadedDatabase } from "./database-context.ts";
import type { Reads } from "./list-reads.ts";
import { standingStill, withKnown, withoutItem } from "./list-state.ts";
import type { SetList } from "./list-state.ts";
import { useRoute } from "./navigate-context.ts";
import { useMark } from "./use-marks.ts";
import type { Mark } from "./use-marks.ts";

export function useSave(reads: Reads, setList: SetList) {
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

export function useRemove(setList: SetList, reads: Reads) {
  const database = useLoadedDatabase();

  return useCallback(
    async (id: number, whenGone: () => void): Promise<void> => {
      await removeItem(id, database);

      flushSync(() => {
        setList((current) => withoutItem(current, id));
        whenGone();
      });

      reads.reload();
    },
    [database, reads, setList],
  );
}

export function useForget(setList: SetList, reads: Reads) {
  const { now, gone } = useRoute();

  return useCallback(
    (id: number) => {
      const { address, visit } = now();

      setList((current) => withoutItem(current, id));
      reads.reload();

      if (itemIdOf(pathOf(address)) === id) gone(visit);
    },
    [gone, now, reads, setList],
  );
}

export function useRowMark(setList: SetList): Mark {
  const mark = useMark();

  return useCallback(
    (item, read) => {
      setList((current) => standingStill(current, item.id));
      mark(item, read);
    },
    [mark, setList],
  );
}
