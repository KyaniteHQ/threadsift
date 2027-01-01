import { focusManager } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { createContext, use, useEffect, useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import { MESSAGES } from "../base/messages.ts";
import { provided } from "../base/provided.ts";
import { useLatest } from "../base/use-latest.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import type { Deletions } from "./deletions.ts";
import { libraryDeletions } from "./library-deletions.ts";
import { createLibraryItems } from "./library-items.ts";
import type { LibraryItems } from "./library-items.ts";
import { createNoteWrites } from "./note-writes.ts";
import type { NoteWrites } from "./note-writes.ts";
import { newQueryClient } from "./queries.ts";
import { createWaitingRemovals } from "./waiting-removals.ts";
import type { WaitingRemovals } from "./waiting-removals.ts";

interface LibraryStore {
  readonly client: QueryClient;
  readonly items: LibraryItems;
  readonly noteWrites: NoteWrites;
  readonly deletions: Deletions;
  readonly waitingRemovals: WaitingRemovals;
  readonly forget: (id: number) => void;
}

type Identity = Pick<LibraryDatabase, "name" | "recheck">;

function createLibraryStore(
  library: Identity,
  signIn: Readonly<RefObject<string | null>>,
): LibraryStore {
  const client = newQueryClient();
  const items = createLibraryItems(client);
  const deletions = libraryDeletions(library, signIn, items);

  return {
    client,
    items,
    noteWrites: createNoteWrites(),
    deletions,
    waitingRemovals: createWaitingRemovals(library.name, client),
    forget: (id) => {
      deletions.missing(id);
      items.reload();
    },
  };
}

export const LibraryStoreContext = createContext<LibraryStore | null>(null);

function useLibraryLeft({ deletions, waitingRemovals }: LibraryStore): void {
  useLayoutEffect(() => {
    window.addEventListener("pagehide", deletions.pageHides);
    window.addEventListener("pagehide", waitingRemovals.pageHides);

    return () => {
      window.removeEventListener("pagehide", deletions.pageHides);
      window.removeEventListener("pagehide", waitingRemovals.pageHides);
      deletions.leave();
      waitingRemovals.leave();
      MESSAGES.closeTitled();
    };
  }, [deletions, waitingRemovals]);
}

function useSeenAgain({ seenAgain }: LibraryItems): void {
  useEffect(
    () =>
      focusManager.subscribe((visible) => {
        if (visible) seenAgain();
      }),
    [seenAgain],
  );
}

export function useNewLibraryStore(): LibraryStore {
  const { name, recheck, signIn } = useLibraryDatabase();
  const latestSignIn = useLatest(signIn);

  const store = useMemo(
    () => createLibraryStore({ name, recheck }, latestSignIn),
    [latestSignIn, name, recheck],
  );

  useLibraryLeft(store);
  useSeenAgain(store.items);

  return store;
}

export function useLibraryStore(): LibraryStore {
  return provided(use(LibraryStoreContext), "useLibraryStore");
}
