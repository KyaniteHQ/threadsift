import { createContext, use, useMemo } from "react";

import type { Copies } from "./copies.ts";
import { useLibraryDatabase } from "./database-context.ts";
import type { LibraryDatabase } from "./database-context.ts";
import { createItemWrites } from "./item-writes.ts";
import type { ItemWrites } from "./item-writes.ts";
import { showMarkTrouble } from "./mark-messages.ts";
import { createMarks } from "./marks.ts";
import type { Marks } from "./marks.ts";
import { provided } from "./provided.ts";
import { putReadMark } from "./read-mark-api.ts";
import { readShelf, swapOlder } from "./shelf-api.ts";
import { NO_SHELF, createShelf } from "./shelf.ts";
import type { ShelfStore } from "./shelf.ts";
import { showOtherVersion } from "./version-message.ts";

interface DrawnLibrary extends Copies {
  readonly reload: () => void;
}

interface LibraryStore {
  readonly writes: ItemWrites;
  readonly marks: Marks;
  readonly shelf: ShelfStore;
  readonly draws: (library: DrawnLibrary) => () => void;
}

function ownerShelf(database: string, recheck: () => void): ShelfStore {
  return createShelf({
    read: (signal) => readShelf(database, signal),
    swap: (request) => swapOlder(database, request),
    replaced: recheck,
    otherVersion: showOtherVersion,
  });
}

function createLibraryStore(
  database: string,
  viewer: LibraryDatabase["viewer"],
  recheck: () => void,
): LibraryStore {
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
    shelf: viewer === "visitor" ? NO_SHELF : ownerShelf(database, recheck),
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
  const { name, viewer, recheck } = useLibraryDatabase();

  return useMemo(() => createLibraryStore(name, viewer, recheck), [name, viewer, recheck]);
}

export function useLibraryStore(): LibraryStore {
  return provided(use(LibraryStoreContext), "useLibraryStore");
}
