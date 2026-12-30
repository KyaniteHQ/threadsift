import { createContext, use, useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import { MESSAGES } from "../base/messages.ts";
import { provided } from "../base/provided.ts";
import { useLatest } from "../base/use-latest.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import type { Deletions } from "./deletions.ts";
import { libraryDeletions } from "./library-deletions.ts";
import type { DrawnLibrary } from "./library-deletions.ts";
import { createNoteWrites } from "./note-writes.ts";
import type { NoteWrites } from "./note-writes.ts";

interface LibraryStore {
  readonly noteWrites: NoteWrites;
  readonly deletions: Deletions;
  readonly draws: (library: DrawnLibrary) => () => void;
}

type Identity = Pick<LibraryDatabase, "name" | "recheck">;

function createLibraryStore(
  library: Identity,
  signIn: Readonly<RefObject<string | null>>,
): LibraryStore {
  let drawn: DrawnLibrary | null = null;

  return {
    noteWrites: createNoteWrites(),
    deletions: libraryDeletions(library, signIn, () => drawn),
    draws: (shown) => {
      drawn = shown;

      return () => {
        if (drawn === shown) drawn = null;
      };
    },
  };
}

export const LibraryStoreContext = createContext<LibraryStore | null>(null);

function useLibraryLeft({ deletions }: LibraryStore): void {
  useLayoutEffect(() => {
    window.addEventListener("pagehide", deletions.pageHides);

    return () => {
      window.removeEventListener("pagehide", deletions.pageHides);
      deletions.leave();
      MESSAGES.closeTitled();
    };
  }, [deletions]);
}

export function useNewLibraryStore(): LibraryStore {
  const { name, recheck, signIn } = useLibraryDatabase();
  const latestSignIn = useLatest(signIn);

  const store = useMemo(
    () => createLibraryStore({ name, recheck }, latestSignIn),
    [latestSignIn, name, recheck],
  );

  useLibraryLeft(store);

  return store;
}

export function useLibraryStore(): LibraryStore {
  return provided(use(LibraryStoreContext), "useLibraryStore");
}
