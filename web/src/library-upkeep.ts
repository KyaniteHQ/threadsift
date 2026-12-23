import { useCallback } from "react";

import { regenerateDigest, saveLink } from "./api.ts";
import type { SaveResult, SaveTarget } from "./api.ts";
import { useLoadedDatabase } from "./database-context.ts";
import { useLibraryStore } from "./library-store.ts";
import type { Reads } from "./list-reads.ts";
import { standingStill, withKnown } from "./list-state.ts";
import type { SetList } from "./list-state.ts";
import { useMark } from "./use-marks.ts";
import type { Mark } from "./use-marks.ts";

export function useSave(reads: Reads, setList: SetList) {
  const database = useLoadedDatabase();
  const { deletions } = useLibraryStore();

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

      if (target.kind === "paste") deletions.keep(result.item.id);

      reads.reload();

      return result;
    },
    [database, deletions, reads, setList],
  );
}

export function useForget(reads: Reads) {
  const { deletions } = useLibraryStore();

  return useCallback(
    (id: number) => {
      deletions.missing(id);
      reads.reload();
    },
    [deletions, reads],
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
