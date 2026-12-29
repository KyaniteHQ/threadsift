import { createContext, use, useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import { MESSAGES } from "../base/messages.ts";
import { provided } from "../base/provided.ts";
import { useLatest } from "../base/use-latest.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import type { Deletions } from "./deletions.ts";
import { createItemWrites } from "./item-writes.ts";
import type { ItemWrites } from "./item-writes.ts";
import { deletingOf, libraryDeletions } from "./library-deletions.ts";
import type { DrawnLibrary } from "./library-deletions.ts";
import { libraryMarks } from "./library-marks.ts";
import { libraryShelf } from "./library-shelf.ts";
import type { Marks } from "./marks.ts";
import type { ShelfStore } from "./shelf.ts";

interface LibraryStore {
  readonly writes: ItemWrites;
  readonly noteWrites: ItemWrites;
  readonly marks: Marks;
  readonly deletions: Deletions;
  readonly shelf: ShelfStore;
  readonly draws: (library: DrawnLibrary) => () => void;
}

type Identity = Pick<LibraryDatabase, "name" | "viewer" | "recheck">;

function createLibraryStore(
  library: Identity,
  signIn: Readonly<RefObject<string | null>>,
): LibraryStore {
  const writes = createItemWrites();
  let drawn: DrawnLibrary | null = null;

  const marks = libraryMarks(library, writes, () => drawn);

  const deletions = libraryDeletions(
    library,
    signIn,
    () => drawn,
    () => {
      if (drawn !== null) shelf.read();
    },
  );

  const shelf = libraryShelf(library, () => deletingOf(deletions.hidden()));

  return {
    writes,
    noteWrites: createItemWrites(),
    marks,
    deletions,
    shelf,
    draws: (shown) => {
      drawn = shown;

      return () => {
        if (drawn === shown) drawn = null;
      };
    },
  };
}

export const LibraryStoreContext = createContext<LibraryStore | null>(null);

function useLibraryLeft({ deletions, marks }: LibraryStore): void {
  useLayoutEffect(() => {
    window.addEventListener("pagehide", deletions.pageHides);

    return () => {
      window.removeEventListener("pagehide", deletions.pageHides);
      deletions.leave();
      marks.leave();
      MESSAGES.closeTitled();
    };
  }, [deletions, marks]);
}

export function useNewLibraryStore(): LibraryStore {
  const { name, viewer, recheck, signIn } = useLibraryDatabase();
  const latestSignIn = useLatest(signIn);

  const store = useMemo(
    () => createLibraryStore({ name, viewer, recheck }, latestSignIn),
    [latestSignIn, name, viewer, recheck],
  );

  useLibraryLeft(store);

  return store;
}

export function useLibraryStore(): LibraryStore {
  return provided(use(LibraryStoreContext), "useLibraryStore");
}
