import { createContext, use, useMemo } from "react";

import type { Copies } from "./copies.ts";
import { useLibraryDatabase } from "./database-context.ts";
import { createItemWrites } from "./item-writes.ts";
import type { ItemWrites } from "./item-writes.ts";
import { showMarkTrouble } from "./mark-messages.ts";
import { createMarks } from "./marks.ts";
import type { Marks } from "./marks.ts";
import { provided } from "./provided.ts";
import { putReadMark } from "./read-mark-api.ts";

interface DrawnLibrary extends Copies {
  readonly reload: () => void;
}

interface LibraryStore {
  readonly writes: ItemWrites;
  readonly marks: Marks;
  readonly draws: (library: DrawnLibrary) => () => void;
}

function createLibraryStore(database: string, recheck: () => void): LibraryStore {
  const writes = createItemWrites();
  let drawn: DrawnLibrary | null = null;

  const marks = createMarks((id, request) => putReadMark(database, id, request), writes, {
    answered: (item, origin) => drawn?.take(item, origin),
    confirm: (id) => {
      void drawn?.confirm(id);
    },
    missing: () => drawn?.reload(),
    replaced: recheck,
    tell: showMarkTrouble,
  });

  return {
    writes,
    marks,
    draws: (library) => {
      drawn = library;

      return () => {
        if (drawn === library) drawn = null;
      };
    },
  };
}

export const LibraryStoreContext = createContext<LibraryStore | null>(null);

export function useNewLibraryStore(): LibraryStore {
  const { name, recheck } = useLibraryDatabase();

  return useMemo(() => createLibraryStore(name, recheck), [name, recheck]);
}

export function useLibraryStore(): LibraryStore {
  return provided(use(LibraryStoreContext), "useLibraryStore");
}
